import type { Notice } from 'db/repositories/disruptions'
import { getLineByOperator } from 'utils/line'
import { getOperatorByCode } from 'utils/operator'
import { describeLine } from './options'

// Draw the bot's messages from what is stored, so a repeated tap always shows the real state.

/** Discord's component types and button styles. */
const ACTION_ROW = 1
const BUTTON = 2
const PRIMARY = 1
const SECONDARY = 2
const SUCCESS = 3

/** Only the person who asked sees it. */
const EPHEMERAL = 64

/** Discord allows five rows of buttons, one per notice. */
export const MAX_LISTED = 5

export const ACTIONS = ['send', 'discard', 'confirm', 'end', 'list-confirm', 'list-end'] as const
export type Action = (typeof ACTIONS)[number]

const button = (action: Action, id: string, label: string, style: number) =>
  ({ type: BUTTON, custom_id: `${action}:${id}`, label, style })

type Button = ReturnType<typeof button>

export interface Message {
  content: string
  components: { type: number, components: Button[] }[]
  allowed_mentions: { parse: [] }
  flags?: number
}

const message = (content: string, rows: Button[][] = []): Message => ({
  content,
  components: rows.map(components => ({ type: ACTION_ROW, components })),
  allowed_mentions: { parse: [] }
})

export const privately = (shown: Message): Message => ({ ...shown, flags: EPHEMERAL })

export const plain = (content: string): Message => message(content)

/** Show text as typed: no formatting, no mentions. */
export function escapeMarkdown(text: string): string {
  return text.replace(/[\\*_~`|<>#@[\]]/g, '\\$&')
}

/** Discord counts these up and down by itself. */
const relative = (seconds: number) => `<t:${seconds}:R>`

function describeScope({ operator: code, lineCode, stationId }: Notice['scopes'][number], stationNames: ReadonlyMap<string, string>): string {
  const operator = getOperatorByCode(code)
  const line = operator && lineCode !== null ? getLineByOperator(operator.code, lineCode) : null
  const where = operator ? describeLine({ operator: operator.code, line }) : code
  return stationId === null ? where : `${stationNames.get(stationId) ?? stationId} (${where})`
}

/** The notice as riders would see it. `prefix` numbers it in the list. */
function describeNotice(notice: Notice, stationNames: ReadonlyMap<string, string>, age: string, prefix = ''): string {
  const where = notice.scopes.map(scope => describeScope(scope, stationNames)).join(', ')
  return [
    `**${prefix}Ada laporan di ${escapeMarkdown(where)}**`,
    `${escapeMarkdown(notice.note ?? '')} · ${age}`,
    // Angle brackets keep Discord from adding a preview.
    ...(notice.link ? [`<${notice.link}>`] : [])
  ].join('\n')
}

/** One notice and what can be done with it. `now` is in Unix seconds. */
export function renderNotice(notice: Notice, stationNames: ReadonlyMap<string, string>, now: number): Message {
  const { id, publishedAt, confirmedAt, expiresAt, endedAt } = notice

  if (publishedAt === null) {
    const minutes = Math.round((expiresAt - confirmedAt) / 60)
    return message(
      `${describeNotice(notice, stationNames, 'baru aja')}\n\nHilang sendiri setelah ${minutes} menit`,
      [[button('send', id, 'Kirim', PRIMARY), button('discard', id, 'Batal', SECONDARY)]]
    )
  }

  const text = describeNotice(notice, stationNames, relative(confirmedAt))
  if (endedAt !== null) return message(`${text}\n\nUdah normal ${relative(endedAt)}`)

  const status = expiresAt > now
    ? `Terkirim, hilang ${relative(expiresAt)}\nBelum tampil di aplikasi`
    : `Udah hilang ${relative(expiresAt)}`
  return message(
    `${text}\n\n${status}`,
    [[button('confirm', id, 'Masih', PRIMARY), button('end', id, 'Udah normal', SUCCESS)]]
  )
}

/** The active notices. An empty list never means all is well. */
export function renderList(notices: Notice[], stationNames: ReadonlyMap<string, string>): Message {
  if (notices.length === 0) return message('Gak ada laporan aktif')
  return message(
    notices.map((notice, i) =>
      `${describeNotice(notice, stationNames, relative(notice.confirmedAt), `${i + 1}. `)}\nHilang ${relative(notice.expiresAt)}`
    ).join('\n\n'),
    notices.map(({ id }, i) => [
      button('list-confirm', id, `${i + 1}. Masih`, PRIMARY),
      button('list-end', id, `${i + 1}. Udah normal`, SUCCESS)
    ])
  )
}
