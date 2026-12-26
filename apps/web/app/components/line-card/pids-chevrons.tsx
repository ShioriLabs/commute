import { lineStroke } from 'utils/oklch'

/** The `>>` from KCI's platform displays. Decorative; the row's label says it. */
export default function PidsChevrons({ color }: { color: string }) {
  return (
    <span className="inline-flex items-center gap-[1px] shrink-0" aria-hidden="true">
      {[0, 1, 2].map(i => (
        <span
          key={i}
          className="text-base font-black leading-none motion-safe:animate-pulse"
          style={{ color: lineStroke(color), animationDelay: `${i * 180}ms`, animationDuration: '1.2s' }}
        >
          ›
        </span>
      ))}
    </span>
  )
}
