import { WarningCircleIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import { reportIssueUrl } from '~/lib/report-issue'

/** "Laporkan masalah" at the foot of a page, as on Android. `page` is the path being reported. */
export default function ReportIssueLink({ page, className }: { page: string | null, className?: string }) {
  return (
    <a
      href={reportIssueUrl(page)}
      target="_blank"
      rel="noreferrer"
      className={clsx('w-fit min-h-11 flex items-center gap-3 font-semibold text-brand', className)}
    >
      <WarningCircleIcon weight="fill" aria-hidden className="w-6 h-6 shrink-0" />
      Laporkan masalah
    </a>
  )
}
