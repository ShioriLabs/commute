import { BusIcon, TrainSimpleIcon } from '@phosphor-icons/react'
import type { ExitSign, StationExit } from '@commute/schemas'
import ExitBadge from '~/components/exit-badge'
import PaneLink from '~/components/pane-stack/pane-link'
import { useMemo } from 'react'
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

function SignLine({ sign }: { sign: ExitSign }) {
  const pane = sign.stationId ? stationPane(sign.stationId) : null
  const Icon = sign.kind === 'BUS' ? BusIcon : TrainSimpleIcon
  const label = (
    <>
      {sign.kind
        ? (
            <span className="flex items-center h-lh shrink-0">
              <Icon weight="bold" className="w-4 h-4" aria-hidden="true" />
            </span>
          )
        : null}
      <span>{sign.text}</span>
    </>
  )

  if (!pane) return <span className="flex items-start gap-1.5 text-gray-600">{label}</span>

  return (
    <PaneLink pane={pane} className="flex items-start gap-1.5 text-brand font-semibold">
      {label}
    </PaneLink>
  )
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
      <ul className="flex flex-col gap-5 mt-4">
        {exits.map(exit => (
          <li key={exit.id} className="flex flex-col gap-1.5 px-4">
            <div className="flex flex-row items-start gap-2">
              <span className="flex items-center h-lh shrink-0">
                <ExitBadge code={exit.ref} />
              </span>
              <span className="font-semibold min-w-0">{exit.name ?? `Pintu ${exit.ref}`}</span>
            </div>
            {exit.signs?.length
              ? (
                  <ul className="flex flex-col gap-1">
                    {exit.signs.map(sign => (
                      <li key={sign.text}><SignLine sign={sign} /></li>
                    ))}
                  </ul>
                )
              : null}
          </li>
        ))}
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
