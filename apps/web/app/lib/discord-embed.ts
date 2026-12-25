import { formatRupiah } from '../../utils/format'
import { vocabFor } from './page-titles'
import { formatFare, type SharedFare, type SharedRide } from './shared-fare'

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
  price: SharedFare
  /** "KCI:B" to "Lin Bogor". */
  lineNames: Record<string, string>
}

/** "KRL Lin Bogor", "TransJakarta Koridor 9": riders know a bus by its number, not its name. */
function serviceName(line: string, operator: string, lineNames: Record<string, string>): string {
  if (line === 'KCI:A') return 'KA Bandara'
  if (operator === 'APCGK') return 'Kalayang'
  const name = operator === 'TJ' ? `Koridor ${line.split(':')[1]}` : lineNames[line]
  return [vocabFor(operator).mode, name].filter(Boolean).join(' ')
}

function routeSteps(rides: SharedRide[], lineNames: Record<string, string>): string[] {
  return rides.map((ride, i) => {
    const before = rides[i - 1]
    const walk = before && before.to !== ride.from ? `Jalan ke ${ride.from}, naik` : 'Naik'
    const towards = ride.headsign && ride.headsign !== ride.to ? ` arah ${ride.headsign}` : ''
    return `${walk} ${serviceName(ride.line, ride.operator, lineNames)}${towards}, turun di **${ride.to}**`
  })
}

export function fareEmbed({ from, to, fareUrl, price: { rides, fare, peakFare }, lineNames }: FareEmbedInput): string {
  const price = peakFare === null
    ? `# ${formatFare(fare)}`
    : `# ${formatRupiah(fare)}\n**${formatRupiah(peakFare)}** pas jam sibuk (hari kerja 06.00-09.00 dan 16.00-20.00)`
  const steps = routeSteps(rides, lineNames)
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
