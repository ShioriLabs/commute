import { type Context, Hono } from 'hono'

import type { Bindings } from 'app'
import { DisruptionRepository, type Notice } from 'db/repositories/disruptions'
import { StationRepository } from 'db/repositories/stations'
import { LIST_COMMAND, MAX_MINUTES, MAX_NOTE_LENGTH, REPORT_COMMAND } from 'utils/discord/commands'
import { type Action, ACTIONS, MAX_LISTED, type Message, plain, privately, renderList, renderNotice } from 'utils/discord/messages'
import { isOnLine, parseLine, parseLink, parseMinutes, parseNote, suggestLines, suggestStations } from 'utils/discord/options'
import { isFromDiscord } from 'utils/discord/verify'
import { BadRequest, PayloadTooLarge, ServiceUnavailable, Unauthorized } from 'utils/response'

/**
 * Disruption reports from Discord. See docs/disruptions.md. Discord calls this over HTTP and wants
 * an answer within 3 seconds. Never store or log who sent it.
 */
const app = new Hono<{ Bindings: Bindings }>()

/** Discord's interaction and response types. */
const INTERACTION = { PING: 1, COMMAND: 2, COMPONENT: 3, AUTOCOMPLETE: 4 } as const
const RESPONSE = { PONG: 1, MESSAGE: 4, UPDATE_MESSAGE: 7, CHOICES: 8 } as const

/** Far above any interaction we ask for. */
const MAX_BODY_BYTES = 65_536

interface Option {
  name: string
  value?: unknown
  focused?: boolean
}

interface Interaction {
  type: number
  data?: { name?: string, options?: Option[], custom_id?: string }
  /** `member` in a server, `user` in a DM. */
  member?: { user?: { id?: string } }
  user?: { id?: string }
}

type DiscordContext = Context<{ Bindings: Bindings }>

function isAllowed({ member, user }: Interaction, allowedUsers: string): boolean {
  const id = member?.user?.id ?? user?.id
  return !!id && allowedUsers.split(',').some(allowed => allowed.trim() === id)
}

const reply = (c: DiscordContext, message: Message) => c.json({ type: RESPONSE.MESSAGE, data: message })
const refuse = (c: DiscordContext, content: string) => reply(c, privately(plain(content)))
const replaceMessage = (c: DiscordContext, message: Message) => c.json({ type: RESPONSE.UPDATE_MESSAGE, data: message })

async function stationNamesOf(c: DiscordContext, notices: Notice[]): Promise<Map<string, string>> {
  const ids = notices.flatMap(({ scopes }) => scopes.flatMap(({ stationId }) => stationId ?? []))
  if (ids.length === 0) return new Map()
  const stations = await new StationRepository(c.env.DB).getByIds([...new Set(ids)])
  return new Map(stations.map(({ id, name }) => [id, name]))
}

async function listMessage(c: DiscordContext, now: number): Promise<Message> {
  const notices = await new DisruptionRepository(c.env.DB).getActive(now, MAX_LISTED)
  return privately(renderList(notices, await stationNamesOf(c, notices)))
}

async function handleSuggest(c: DiscordContext, options: Option[]) {
  const focused = options.find(option => option.focused)
  const query = String(focused?.value ?? '')
  const answer = (choices: ReturnType<typeof suggestLines>) => c.json({ type: RESPONSE.CHOICES, data: { choices } })

  if (focused?.name === 'line') return answer(suggestLines(query))

  const target = parseLine(options.find(({ name }) => name === 'line')?.value)
  if (focused?.name !== 'station' || !target) return answer([])
  const stations = await new StationRepository(c.env.DB).getAllByOperator(target.operator)
  return answer(suggestStations(query, target, stations))
}

async function handleReport(c: DiscordContext, options: Option[], now: number) {
  const values = Object.fromEntries(options.map(({ name, value }) => [name, value]))

  const target = parseLine(values.line)
  if (!target) return refuse(c, 'Lin-nya gak ketemu, pilih dari daftar ya')
  const note = parseNote(values.note)
  if (!note) return refuse(c, `Isi note, paling panjang ${MAX_NOTE_LENGTH} karakter`)
  const link = values.link === undefined ? null : parseLink(values.link)
  if (values.link !== undefined && !link) return refuse(c, 'Link-nya harus https')
  const minutes = parseMinutes(values.minutes)
  if (!minutes) return refuse(c, `Menitnya 1 sampai ${MAX_MINUTES}`)

  const station = typeof values.station === 'string'
    ? await new StationRepository(c.env.DB).getById(values.station)
    : null
  if (values.station !== undefined && !(station && isOnLine(station, target))) {
    return refuse(c, 'Stasiunnya gak ada di lin itu, pilih dari daftar ya')
  }

  const notice = await new DisruptionRepository(c.env.DB).createDraft({
    source: 'MAINTAINER',
    note,
    link,
    minutes,
    scope: {
      operator: target.operator,
      lineCode: target.line?.lineCode ?? null,
      stationId: station?.id ?? null,
      toStationId: null
    }
  }, now)
  return reply(c, renderNotice(notice, new Map(station ? [[station.id, station.name]] : []), now))
}

async function handleButton(c: DiscordContext, customId: string, now: number) {
  const separator = customId.indexOf(':')
  const action = customId.slice(0, separator) as Action
  const id = customId.slice(separator + 1)
  if (!ACTIONS.includes(action)) return refuse(c, 'Tombolnya gak dikenal')

  const disruptions = new DisruptionRepository(c.env.DB)
  switch (action) {
    case 'send':
      await disruptions.publish(id, now)
      break
    case 'discard':
      await disruptions.discard(id)
      break
    case 'confirm':
    case 'list-confirm':
      await disruptions.confirm(id, now)
      break
    case 'end':
    case 'list-end':
      await disruptions.end(id, now)
      break
  }

  if (action.startsWith('list-')) return replaceMessage(c, await listMessage(c, now))

  const notice = await disruptions.getById(id)
  if (!notice) return replaceMessage(c, plain('Dibatalin'))
  return replaceMessage(c, renderNotice(notice, await stationNamesOf(c, [notice]), now))
}

app.post('/', async (c) => {
  // Set it here, or the /_internal cache policy makes these answers cacheable.
  c.header('Cache-Control', 'no-store')

  const { DISCORD_PUBLIC_KEY: publicKey, DISCORD_ALLOWED_USERS: allowedUsers } = c.env
  if (!publicKey || !allowedUsers) {
    return c.json(ServiceUnavailable('DISCORD_NOT_CONFIGURED', 'Discord is not configured'), 503)
  }
  if (Number(c.req.header('Content-Length') ?? 0) > MAX_BODY_BYTES) return c.json(PayloadTooLarge(), 413)

  const now = Math.floor(Date.now() / 1000)
  const body = await c.req.text()
  const signed = await isFromDiscord({
    publicKey,
    signature: c.req.header('X-Signature-Ed25519'),
    timestamp: c.req.header('X-Signature-Timestamp'),
    body
  }, now)
  // Discord sends bad signatures on purpose and drops the address unless it gets a 401.
  if (!signed) return c.json(Unauthorized('BAD_SIGNATURE', 'Invalid request signature'), 401)

  const interaction = JSON.parse(body) as Interaction
  const { type, data } = interaction
  if (type === INTERACTION.PING) return c.json({ type: RESPONSE.PONG })

  if (!isAllowed(interaction, allowedUsers)) {
    return type === INTERACTION.AUTOCOMPLETE
      ? c.json({ type: RESPONSE.CHOICES, data: { choices: [] } })
      : refuse(c, 'Kamu gak punya akses')
  }

  if (type === INTERACTION.AUTOCOMPLETE) return handleSuggest(c, data?.options ?? [])
  if (type === INTERACTION.COMPONENT) return handleButton(c, data?.custom_id ?? '', now)
  if (type === INTERACTION.COMMAND && data?.name === REPORT_COMMAND) return handleReport(c, data.options ?? [], now)
  if (type === INTERACTION.COMMAND && data?.name === LIST_COMMAND) return reply(c, await listMessage(c, now))
  return c.json(BadRequest('UNKNOWN_INTERACTION', 'Unknown interaction'), 400)
})

export default app
