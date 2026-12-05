import { BusIcon, TrainSimpleIcon } from '@phosphor-icons/react'
import type { ExitSign, StationExit } from '@commute/schemas'
import ExitBadge from '~/components/exit-badge'
import PaneLink from '~/components/pane-stack/pane-link'
import { useMemo } from 'react'
import { groupExitSigns } from 'utils/exit-signs'
import { Link } from 'react-router'

/*
 * A station id is `${operator}-${code}` and the code may itself contain dashes
 * only for operators we do not link to, so the first dash is the split.
 */
function stationPane(stationId: string) {
  const dash = stationId.indexOf('-')
  if (dash <= 0) return null
  return { kind: 'station' as const, operator: stationId.slice(0, dash), code: stationId.slice(dash + 1) }
}

/*
 * A connection on the sign: the board's own icon and text, as a pill. Pills
 * because these are the only tappable lines on a sign, and a pill says so
 * where pink text among dark text did not. A connection without a station to
 * open is still drawn as one, just not as a link.
 */
function Connection({ sign }: { sign: ExitSign }) {
  const pane = sign.stationId ? stationPane(sign.stationId) : null
  const Icon = sign.kind === 'BUS' ? BusIcon : TrainSimpleIcon
  const className = 'inline-flex items-start gap-1.5 px-2.5 py-1 rounded-lg bg-white/70 text-signage text-sm font-semibold'
  const label = (
    <>
      <span className="flex items-center h-lh shrink-0">
        <Icon weight="bold" className="w-4 h-4" aria-hidden="true" />
      </span>
      <span>{sign.text}</span>
    </>
  )
  return pane
    ? <PaneLink pane={pane} className={className}>{label}</PaneLink>
    : <span className={className}>{label}</span>
}

/**
 * The station's exits, each as the board prints it: the signed code in the
 * Jak Lingko badge, then the board's entries in their printed order. An entry
 * that names a station or halte links to it.
 *
 * Renders nothing for a station with no exits recorded, which is most of them:
 * the list is backfilled station by station, so an empty one is "not yet", and
 * a section saying so would only advertise the gap.
 */
export default function StationExits({ exits }: { exits: StationExit[] | undefined }) {
  const HAS_OSM_DATA = useMemo(() => exits?.some(exit => exit.source === 'OSM') ?? false, [exits])

  if (!exits?.length) return null

  return (
    <section className="mt-8">
      <h2 className="font-semibold text-lg px-4">Pintu Keluar</h2>
      {/* Each exit as its board is printed: yellow, dark text, the code up
          front. Then the lines grouped as a rider reads them (see
          utils/exit-signs.ts): streets, nearby places, connections. */}
      <ul className="flex flex-col gap-3 mt-4">
        {exits.map((exit) => {
          const { streets, landmarks, connections } = groupExitSigns(exit.signs ?? [])
          return (
            <li key={exit.id} className="flex flex-col gap-2 p-4 rounded-xl bg-exit text-signage">
              <div className="flex flex-row items-start gap-2">
                <span className="flex items-center h-lh shrink-0">
                  <ExitBadge code={exit.ref} tone="inverse" />
                </span>
                <span className="font-bold min-w-0">{exit.name ?? `Pintu ${exit.ref}`}</span>
              </div>
              {streets.length
                ? <p className="font-semibold">{streets.map(sign => sign.text).join(', ')}</p>
                : null}
              {landmarks.length
                ? <p className="text-signage/75">{landmarks.map(sign => sign.text).join(', ')}</p>
                : null}
              {connections.length
                ? (
                    <ul className="flex flex-row flex-wrap gap-1.5">
                      {connections.map(sign => <li key={sign.text}><Connection sign={sign} /></li>)}
                    </ul>
                  )
                : null}
            </li>
          )
        })}
      </ul>
      {HAS_OSM_DATA
        ? (
            <p className="px-4 font-semibold text-gray-600 text-sm mt-4">
              Sebagian atau semua data pintu keluar di atas bersumber dari OpenStreetMap
              <br />
              © OpenStreetMap contributors
              &nbsp;
              <Link to="/settings/legal/data-attributions" className="text-brand">Lihat Atribusi Data</Link>
            </p>
          )
        : null}
    </section>
  )
}
