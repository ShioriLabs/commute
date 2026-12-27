import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import app, { type Bindings } from 'app'
import { createTestD1, type TestD1 } from 'db/testing/sqlite-d1'

const START = Date.parse('2026-12-28T00:30:00Z')
const MINUTE = 60_000
const USER = '111222333444555666'

const toHex = (buffer: ArrayBuffer) => Buffer.from(buffer).toString('hex')

const keys = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']) as CryptoKeyPair
const otherKeys = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']) as CryptoKeyPair
const publicKey = toHex(await crypto.subtle.exportKey('raw', keys.publicKey) as ArrayBuffer)

let db: TestD1
let env: Partial<Bindings>

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: START })
  // requestLog prints one line per request.
  vi.spyOn(console, 'log').mockImplementation(() => {})
  db = createTestD1()
  for (const [id, name, line] of [['KCI-MRI', 'Manggarai', 'B'], ['KCI-THB', 'Tanah Abang', 'C']] as const) {
    db.query('INSERT INTO stations (id, code, name, region, regionCode, operator) VALUES (?, ?, ?, ?, ?, ?)',
      id, id.slice(4), name, 'Jakarta', 'CGK', 'KCI')
    db.query('INSERT INTO stationLines (id, stationId, lineCode) VALUES (?, ?, ?)', `${id}-${line}`, id, line)
  }
  env = { DB: db.d1, DISCORD_PUBLIC_KEY: publicKey, DISCORD_ALLOWED_USERS: `999, ${USER}` }
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

interface SendOptions {
  signer?: CryptoKey
  timestamp?: number
  tamper?: (body: string) => string
  headers?: Record<string, string>
}

async function send(payload: unknown, { signer = keys.privateKey, timestamp = Date.now() / 1000, tamper = b => b, headers }: SendOptions = {}) {
  const body = JSON.stringify(payload)
  const at = String(Math.floor(timestamp))
  const signature = await crypto.subtle.sign({ name: 'Ed25519' }, signer, new TextEncoder().encode(at + body))
  return app.request('https://api.example.com/_internal/discord', {
    method: 'POST',
    headers: headers ?? { 'X-Signature-Ed25519': toHex(signature), 'X-Signature-Timestamp': at },
    body: tamper(body)
  }, env as Bindings)
}

const PING = { type: 1 }
const from = (id: string) => ({ member: { user: { id } } })
const command = (name: string, values: Record<string, unknown> = {}, user = USER) => ({
  type: 2,
  data: { name, options: Object.entries(values).map(([name, value]) => ({ name, value })) },
  ...from(user)
})
const press = (customId: string, user = USER) => ({ type: 3, data: { custom_id: customId }, ...from(user) })

interface Answer {
  type: number
  data: {
    content: string
    flags?: number
    components: { components: { custom_id: string, label: string }[] }[]
    allowed_mentions: unknown
    choices: { name: string, value: string }[]
  }
}
const ask = async (payload: unknown) => await (await send(payload)).json() as Answer
const buttons = ({ data }: Answer) => data.components.flatMap(row => row.components)
const labels = (answer: Answer) => buttons(answer).map(({ label }) => label)
const rows = () => db.query('SELECT * FROM disruptions')

const REPORT = { line: 'LRTJBDB', note: 'pintu rungkad' }

async function sendReport() {
  const draft = await ask(command('disruption', REPORT))
  const id = buttons(draft)[0]!.custom_id.split(':')[1]!
  return { id, sent: await ask(press(`send:${id}`)) }
}

describe('who may call', () => {
  it('answers a signed ping, never cached', async () => {
    const response = await send(PING)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ type: 1 })
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  })

  it.each<[string, SendOptions]>([
    ['another key', { signer: otherKeys.privateKey }],
    ['a changed body', { tamper: body => `${body} ` }],
    ['an old timestamp', { timestamp: START / 1000 - 301 }],
    ['a future timestamp', { timestamp: START / 1000 + 301 }],
    ['no headers', { headers: {} }],
    ['a malformed signature', { headers: { 'X-Signature-Ed25519': 'zz', 'X-Signature-Timestamp': String(START / 1000) } }]
  ])('refuses %s', async (_, options) => {
    expect((await send(command('disruption', REPORT), options)).status).toBe(401)
    expect(rows()).toEqual([])
  })

  it.each(['DISCORD_PUBLIC_KEY', 'DISCORD_ALLOWED_USERS'] as const)('stays closed without %s', async (name) => {
    delete env[name]
    expect((await send(PING)).status).toBe(503)
  })

  it('refuses people not on the list', async () => {
    const { id } = await sendReport()
    const before = rows()

    // Part of an allowed ID is not enough.
    for (const user of ['777', USER.slice(0, -1), '']) {
      const answer = await ask(command('disruption', REPORT, user))
      expect(answer.data).toMatchObject({ content: 'Kamu gak punya akses', flags: 64 })
      expect((await ask(press(`end:${id}`, user))).type).toBe(4)
      const suggestion = await ask({ type: 4, data: { options: [{ name: 'line', value: '', focused: true }] }, ...from(user) })
      expect(suggestion.data.choices).toEqual([])
    }
    expect(rows()).toEqual(before)
  })

  it('stays out of the public docs', async () => {
    expect(await (await app.request('/openapi.json', {}, env as Bindings)).text()).not.toContain('discord')
  })
})

describe('reporting', () => {
  it('previews, sends, confirms and ends', async () => {
    const draft = await ask(command('disruption', REPORT))
    expect(draft.type).toBe(4)
    expect(draft.data.content).toBe('**Ada laporan di LRT Jabodebek**\npintu rungkad · baru aja\n\nHilang sendiri setelah 60 menit')
    expect(labels(draft)).toEqual(['Kirim', 'Batal'])
    const id = buttons(draft)[0]!.custom_id.split(':')[1]!

    const sent = await ask(press(`send:${id}`))
    expect(sent.type).toBe(7)
    expect(sent.data.content).toContain(`hilang <t:${START / 1000 + 3600}:R>`)
    expect(sent.data.content).toContain('Belum tampil di aplikasi')
    expect(labels(sent)).toEqual(['Masih', 'Udah normal'])

    // A second tap changes nothing.
    vi.setSystemTime(START + MINUTE)
    expect(await ask(press(`send:${id}`))).toEqual(sent)

    vi.setSystemTime(START + 90 * MINUTE)
    expect((await ask(press(`confirm:${id}`))).data.content).toContain(`hilang <t:${START / 1000 + 150 * 60}:R>`)

    const ended = await ask(press(`end:${id}`))
    expect(ended.data.content).toContain('Udah normal')
    expect(labels(ended)).toEqual([])
    expect(await ask(press(`confirm:${id}`))).toEqual(ended)
  })

  it('cancels a draft, but not a sent notice', async () => {
    const draft = await ask(command('disruption', REPORT))
    const cancelled = await ask(press(buttons(draft)[1]!.custom_id))
    expect(cancelled.data).toMatchObject({ content: 'Dibatalin', components: [] })
    expect(rows()).toEqual([])

    const { id } = await sendReport()
    expect(labels(await ask(press(`discard:${id}`)))).toEqual(['Masih', 'Udah normal'])
    expect(rows()).toHaveLength(1)
  })

  it('takes a station, a link and minutes', async () => {
    const { data } = await ask(command('disruption', {
      line: 'KCI:B', note: 'gangguan sinyal', station: 'KCI-MRI', link: 'https://x.com/a/status/1', minutes: 240
    }))
    expect(data.content).toContain('Ada laporan di Manggarai (Lin Bogor, Commuter Line)')
    expect(data.content).toContain('<https://x.com/a/status/1>')
    expect(data.content).toContain('240 menit')
    expect(db.query('SELECT operator, lineCode, stationId, toStationId FROM disruptionScopes'))
      .toEqual([{ operator: 'KCI', lineCode: 'B', stationId: 'KCI-MRI', toStationId: null }])
  })

  it.each<[string, Record<string, unknown>]>([
    ['a made-up line', { line: 'lrt jabodebek' }],
    ['a station on another line', { line: 'KCI:B', station: 'KCI-THB' }],
    ['a made-up station', { station: 'nope' }],
    ['an http link', { link: 'http://x.com' }],
    ['a long note', { note: 'a'.repeat(81) }],
    ['too many minutes', { minutes: 241 }]
  ])('refuses %s privately', async (_, values) => {
    const answer = await ask(command('disruption', { ...REPORT, ...values }))
    expect(answer.data.flags).toBe(64)
    expect(rows()).toEqual([])
  })

  it('pings and formats nothing', async () => {
    const { data } = await ask(command('disruption', { ...REPORT, note: '@everyone **halo** <@1>' }))
    expect(data.allowed_mentions).toEqual({ parse: [] })
    expect(data.content).toContain('\\@everyone \\*\\*halo\\*\\* \\<\\@1\\>')
  })

  it('stores nothing about the reporter', async () => {
    await sendReport()
    expect(JSON.stringify([rows(), db.query('SELECT * FROM disruptionScopes')])).not.toContain(USER)
    expect(JSON.stringify(vi.mocked(console.log).mock.calls)).not.toContain(USER)
  })
})

describe('listing', () => {
  it('never says all is well', async () => {
    const answer = await ask(command('disruptions'))
    expect(answer.data).toMatchObject({ content: 'Gak ada laporan aktif', components: [], flags: 64 })
  })

  it('lists five at most, and redraws after a tap', async () => {
    for (let i = 0; i < 6; i++) await sendReport()
    const list = await ask(command('disruptions'))
    expect(list.data.components).toHaveLength(5)
    expect(labels(list).slice(0, 2)).toEqual(['1. Masih', '1. Udah normal'])

    const after = await ask(press(buttons(list)[1]!.custom_id))
    expect(after.type).toBe(7)
    // The sixth moves up.
    expect(after.data.components).toHaveLength(5)
    expect(JSON.stringify(after)).not.toContain(buttons(list)[1]!.custom_id)
  })
})

describe('suggesting', () => {
  const suggest = async (options: { name: string, value: string, focused?: boolean }[]) =>
    (await ask({ type: 4, data: { options }, ...from(USER) })).data.choices

  it('suggests stations of the chosen line', async () => {
    const station = { name: 'station', value: '', focused: true }
    expect(await suggest([{ name: 'line', value: 'KCI:B' }, station])).toEqual([{ name: 'Manggarai', value: 'KCI-MRI' }])
    expect(await suggest([station])).toEqual([])
  })

  it('suggests lines', async () => {
    expect((await suggest([{ name: 'line', value: 'jabodebek', focused: true }]))[0])
      .toEqual({ name: 'LRT Jabodebek (semua lin)', value: 'LRTJBDB' })
  })
})
