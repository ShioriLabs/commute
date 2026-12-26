import clsx from 'clsx'
import type { Line } from '@commute/schemas'
import LineRoundel from '~/components/line-roundel'

// One end of a fare pair, signed with its lines. The stack grows left, so leave room and cap it.
// See endpointRoundelLines.

/** Fixed width, so names line up. Stacked roundels hang out to the left; the first line keeps the column. */
export const ROUNDEL_COL = 'w-6 shrink-0'

/** Overlap, 16 of 24px. The ones behind only say "this stop has others". */
const ROUNDEL_STACK_OVERLAP_PX = 16

/** Shrink each one further back. Use `scale`, which leaves the layout alone. */
const ROUNDEL_STACK_SCALE = 0.85

/** The stacked roundels, or a dot while there are none. Shared by both forms of the row. */
export default function EndpointMark({ marks }: { marks: { line: Line, operator: string }[] }) {
  return (
    <span className={clsx(ROUNDEL_COL, 'relative flex justify-center')}>
      {marks.length > 0
        ? (
            // Reversed, so the first line ends up rightmost. Absolute, so the stack only grows left.
            <span className="absolute right-0 top-1/2 -translate-y-1/2 flex flex-row-reverse">
              {[...marks].reverse().map((mark, index) => (
                // Offset a wrapper; LineRoundel uses its own `style`. `marginRight`, since the row
                // is reversed.
                <span
                  key={`${mark.operator}:${mark.line.lineCode}`}
                  className="leading-0"
                  style={{
                    ...(index > 0 ? { marginRight: -ROUNDEL_STACK_OVERLAP_PX } : {}),
                    // Set the order by hand, or the smallest ends up on top.
                    zIndex: marks.length - index,
                    // Scale about the right edge, which is the part that shows.
                    ...(index > 0
                      ? {
                          transform: `scale(${ROUNDEL_STACK_SCALE ** index})`,
                          transformOrigin: 'right center'
                        }
                      : {})
                  }}
                >
                  <LineRoundel
                    size="SM"
                    // The operator, not the line's `mode`.
                    operator={mark.operator}
                    code={mark.line.lineCode}
                    color={mark.line.colorCode as `#${string}`}
                  />
                </span>
              ))}
            </span>
          )
        // Holds the column until the lines arrive.
        : <span className="w-2 h-2 rounded-full bg-slate-300" aria-hidden />}
    </span>
  )
}
