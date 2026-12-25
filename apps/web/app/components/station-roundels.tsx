import type { CSSProperties } from 'react'
import clsx from 'clsx'
import LineRoundel from './line-roundel'
import { deprioritizeLines, sortLineKeysForDisplay } from '~/utils/lines'
import { useLines } from '~/hooks/use-lines'

export type StationLine = ReturnType<ReturnType<typeof useLines>['lines']>[number]

/** A station's lines in display order: sorted, thin service last. */
export function useStationLines(operator: string | null, code: string | null, lineKeys: readonly string[]): StationLine[] {
  const { lines: resolveLines } = useLines()
  return resolveLines(deprioritizeLines(sortLineKeysForDisplay(lineKeys, operator ?? undefined), key => key, operator, code))
}

// From this many, a list overlaps into a deck instead of wrapping (TJ halte carry eight or more).
export const ROUNDEL_DECK_FROM = 5

/** Classes for a roundel list and its items: a wrapping row, or a deck once it reaches ROUNDEL_DECK_FROM. */
export function roundelList(count: number, size: 'SM' | 'MD') {
  const deck = count >= ROUNDEL_DECK_FROM
  return {
    list: clsx('flex flex-row items-center', deck ? 'shrink-0' : 'gap-1 flex-wrap'),
    item: (index: number): { className: string, style?: CSSProperties } => deck
      ? { className: clsx('relative flex rounded-full ring-2 ring-paper', index > 0 && (size === 'SM' ? '-ml-2' : '-ml-3')), style: { zIndex: count - index } }
      : { className: 'flex' }
  }
}

export function StationRoundels({ lines, operator, size, morph }: { lines: readonly StationLine[], operator: string | null, size: 'SM' | 'MD', morph?: string }) {
  if (lines.length === 0) return null
  const { list, item } = roundelList(lines.length, size)
  return (
    <ul className={clsx(list, 'shrink-0')}>
      {lines.map((line, index) => (
        <li key={line.lineCode} data-morph={morph && `${morph}-${line.lineCode}`} {...item(index)}>
          <LineRoundel size={size} code={line.lineCode} color={line.colorCode} operator={operator ?? undefined} />
          <span className="sr-only">{line.name}</span>
        </li>
      ))}
    </ul>
  )
}
