import { ArrowsDownUpIcon, BusIcon, TrainSimpleIcon } from '@phosphor-icons/react'
import clsx from 'clsx'

/**
 * Change vehicles. Arrows alone would read as "swap". Size it with `className`; the badge follows
 * the text colour.
 */
export default function TransferIcon({ mode = 'train', className, arrowsClassName = 'text-white' }: {
  mode?: 'train' | 'bus'
  className?: string
  /** For light icons, where the arrows need the background's colour. */
  arrowsClassName?: string
}) {
  const Vehicle = mode === 'bus' ? BusIcon : TrainSimpleIcon
  return (
    <span className={clsx('relative inline-block shrink-0 mr-0.5', className)} aria-hidden="true">
      <Vehicle weight="bold" className="w-full h-full" />
      <span className="absolute -bottom-[10%] -right-[15%] w-[65%] h-[65%] rounded-full bg-current flex items-center justify-center">
        <ArrowsDownUpIcon weight="bold" className={clsx('w-[80%] h-[80%]', arrowsClassName)} />
      </span>
    </span>
  )
}
