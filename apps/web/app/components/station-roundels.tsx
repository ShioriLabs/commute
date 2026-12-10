import LineRoundel from './line-roundel'
import { deprioritizeLines, sortLineKeysForDisplay } from '~/utils/lines'
import { useLines } from '~/hooks/use-lines'

export type StationLine = ReturnType<ReturnType<typeof useLines>['lines']>[number]

/** A station's lines in display order: sorted, thin service last. */
export function useStationLines(operator: string | null, code: string | null, lineKeys: readonly string[]): StationLine[] {
  const { lines: resolveLines } = useLines()
  return resolveLines(deprioritizeLines(sortLineKeysForDisplay(lineKeys, operator ?? undefined), key => key, operator, code))
}

export function StationRoundels({ lines, operator, size, morph }: { lines: readonly StationLine[], operator: string | null, size: 'SM' | 'MD', morph?: string }) {
  if (lines.length === 0) return null
  return (
    <ul className="flex flex-row items-center gap-1 flex-wrap shrink-0">
      {lines.map(line => (
        <li key={line.lineCode} data-morph={morph && `${morph}-${line.lineCode}`} className="flex">
          <LineRoundel size={size} code={line.lineCode} color={line.colorCode} operator={operator ?? undefined} />
          <span className="sr-only">{line.name}</span>
        </li>
      ))}
    </ul>
  )
}
