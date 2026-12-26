import { BusIcon, TrainSimpleIcon } from '@phosphor-icons/react'
import type { ExitSign, StationExit } from '@commute/schemas'
import ExitBadge from '~/components/exit-badge'
import PaneLink from '~/components/pane-stack/pane-link'
import { useMemo } from 'react'
import clsx from 'clsx'
import { sectionTitle } from '~/components/section-title'
import { groupExitSigns } from 'utils/exit-signs'
import { Link } from 'react-router'

/** Split at the first dash. */
function stationPane(stationId: string) {
  const dash = stationId.indexOf('-')
  if (dash <= 0) return null
  return { kind: 'station' as const, operator: stationId.slice(0, dash), code: stationId.slice(dash + 1) }
}

/** A connection from the board, as a pill. Not a link when there is no station to open. */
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

/** The exits, in the order their boards print. Nothing when none are recorded, which means "not yet". */
export default function StationExits({ exits, flush }: { exits: StationExit[] | undefined, flush?: boolean }) {
  const HAS_OSM_DATA = useMemo(() => exits?.some(exit => exit.source === 'OSM') ?? false, [exits])

  if (!exits?.length) return null

  /** Only a letter, as on MRT. These share one board. */
  const isBare = (exit: StationExit) => !exit.name && !exit.signs?.length
  const bare = exits.filter(isBare)

  return (
    <section className={flush ? undefined : 'mt-8'}>
      <h2 className={sectionTitle(flush)}>Pintu Keluar</h2>
      {/* Yellow like the real boards, code first. Grouped by utils/exit-signs.ts. */}
      <ul className={clsx('flex flex-col gap-3', flush ? 'mt-2' : 'mt-4')}>
        {exits.filter(exit => !isBare(exit)).map((exit) => {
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
        {bare.length > 0 && (
          <li className="flex items-start gap-3 p-4 rounded-xl bg-exit text-signage">
            <span className="font-bold">Pintu</span>
            <ul className="flex flex-wrap gap-1.5">
              {bare.map(exit => <li key={exit.id} className="flex items-center h-lh"><ExitBadge code={exit.ref} tone="inverse" /></li>)}
            </ul>
          </li>
        )}
      </ul>
      {HAS_OSM_DATA
        ? (
            <p className={clsx(!flush && 'px-4', 'font-semibold text-gray-600 text-sm mt-4')}>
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
