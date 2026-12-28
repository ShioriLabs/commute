// The slash commands. After a change, run `pnpm discord:register`.

export const MAX_NOTE_LENGTH = 80
export const MAX_LINK_LENGTH = 500
export const DEFAULT_MINUTES = 60
export const MAX_MINUTES = 240

export const REPORT_COMMAND = 'disruption'
export const LIST_COMMAND = 'disruptions'

/** Discord's option types. */
const STRING = 3
const INTEGER = 4

export const COMMANDS = [
  {
    name: REPORT_COMMAND,
    description: 'Laporin gangguan di satu lin atau stasiun',
    options: [
      { type: STRING, name: 'line', description: 'Lin atau operatornya', required: true, autocomplete: true },
      { type: STRING, name: 'note', description: 'Ada apa', required: true, max_length: MAX_NOTE_LENGTH },
      { type: STRING, name: 'station', description: 'Kalau cuma di satu stasiun atau halte', autocomplete: true },
      { type: STRING, name: 'link', description: 'Link ke postingannya', max_length: MAX_LINK_LENGTH },
      {
        type: INTEGER,
        name: 'minutes',
        description: `Hilang setelah berapa menit, biasanya ${DEFAULT_MINUTES}`,
        min_value: 1,
        max_value: MAX_MINUTES
      }
    ]
  },
  {
    name: LIST_COMMAND,
    description: 'Lihat laporan yang masih aktif'
  }
]
