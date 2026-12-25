import type { FareResult } from '@commute/schemas'
import { formatRupiah } from '../../utils/format'
import { vocabFor } from './page-titles'

/*
 * The card Discord draws for a pasted fare link, instead of the Open Graph one.
 * An unknown key or more than 3,000 bytes and Discord silently drops it:
 * https://docs.discord.com/developers/link-previews/component-embeds
 */
const BRAND_PINK = 0xF55875

const CONTAINER = 17
const TEXT = 10
const SEPARATOR = 14
const ACTION_ROW = 1
const BUTTON = 2
const LINK_STYLE = 5

export interface FareEmbedInput {
  from: { name: string, url: string }
  to: { name: string }
  fareUrl: string
  peak: number
  offPeak: number
  legs: FareResult['legs']
  /** "KCI:B" to "Lin Bogor". */
  lineNames: Record<string, string>
}

/** "KRL Lin Bogor", "TransJakarta Koridor 9": riders know a bus by its number, not its name. */
function serviceName(line: string, operator: string, lineNames: Record<string, string>): string {
  if (line === 'KCI:A') return 'KA Bandara'
  const name = operator === 'TJ' ? `Koridor ${line.split(':')[1]}` : lineNames[line]
  return [vocabFor(operator).mode, name].filter(Boolean).join(' ')
}

function routeSteps(legs: FareResult['legs'], lineNames: Record<string, string>): string[] {
  const steps: string[] = []
  let at: string | null = null
  for (const leg of legs) {
    if (leg.type !== 'RIDE') continue
    const walk = at && at !== leg.from.name ? `Jalan ke ${leg.from.name}, naik` : 'Naik'
    const towards = leg.headsign && leg.headsign !== leg.to.name ? ` arah ${leg.headsign}` : ''
    steps.push(`${walk} ${serviceName(leg.line, leg.operator, lineNames)}${towards}, turun di **${leg.to.name}**`)
    at = leg.to.name
  }
  return steps
}

export function fareEmbed({ from, to, fareUrl, peak, offPeak, legs, lineNames }: FareEmbedInput): string {
  const price = peak === offPeak
    ? `# ${formatRupiah(peak)}`
    : `# ${formatRupiah(offPeak)}\n**${formatRupiah(peak)}** pas jam sibuk (hari kerja 06.00-09.00 dan 16.00-20.00)`
  const steps = routeSteps(legs, lineNames)
  const button = (label: string, url: string) => ({ type: BUTTON, style: LINK_STYLE, label: label.slice(0, 80), url })
  return JSON.stringify({
    component: {
      type: CONTAINER,
      accent_color: BRAND_PINK,
      components: [
        { type: TEXT, content: `**${from.name} ➜ ${to.name}**\n${price}` },
        { type: SEPARATOR },
        { type: TEXT, content: steps.length > 1 ? steps.map((step, i) => `${i + 1}. ${step}`).join('\n') : steps.join('') },
        {
          type: ACTION_ROW,
          components: [button('Buka di Commute', fareUrl), button(`Jadwal ${from.name}`, from.url)]
        }
      ]
    }
  })
}
