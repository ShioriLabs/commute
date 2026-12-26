import clsx from 'clsx'

/** A station exit as signed: navy on yellow. Show the ref as stored; long ones stretch into a pill. */
export default function ExitBadge({ code, className, tone = 'default' }: {
  code: string
  className?: string
  /** `inverse` for use on the yellow sign. */
  tone?: 'default' | 'inverse'
}) {
  return (
    <span
      className={clsx(
        'inline-flex items-center justify-center min-w-5.5 h-5.5 px-1 rounded-md font-roundel text-sm font-bold leading-none',
        tone === 'inverse' ? 'bg-signage text-exit' : 'bg-exit text-signage',
        className
      )}
    >
      {code}
    </span>
  )
}
