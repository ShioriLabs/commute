import { createPortal } from 'react-dom'
import { XIcon } from '@phosphor-icons/react'
import BottomSheet from '~/components/bottom-sheet'
import CrowdIcon from './crowd-icon'
import { DENSITY_LEGEND } from './format'

/** What the icons mean. Portalled to <body>, since a parent sheet's transform breaks `fixed`. */
export default function DensityLegendSheet({ open, onClose }: { open: boolean, onClose: () => void }) {
  if (typeof document === 'undefined') return null
  return createPortal(
    <BottomSheet
      open={open}
      onClose={onClose}
      ariaLabel="Arti ikon keramaian"
      // At peek the last level is cut off.
      initialSnap="full"
      header={close => (
        <div className="flex flex-row items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-slate-900">Perkiraan Keramaian</h2>
          <button
            type="button"
            onClick={close}
            aria-label="Tutup arti ikon keramaian"
            className="shrink-0 -mr-2 rounded-full flex items-center justify-center w-9 h-9 text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <XIcon weight="bold" className="w-5 h-5" />
          </button>
        </div>
      )}
    >
      {/* Ignore `ready`; four rows are cheap. px-6 matches the header. */}
      {() => (
        <div className="flex flex-col gap-5 px-6 pt-4 pb-8">
          <ul className="flex flex-col gap-3">
            {DENSITY_LEGEND.map(row => (
              <li key={row.level} className="flex flex-row items-center gap-3">
                <CrowdIcon level={row.level} className="w-7 h-7" />
                <span className="text-sm font-bold text-slate-900">{row.name}</span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-slate-600">
            Dua ikon dengan tanda ~ menandakan keramaiannya bisa di antara 2 ikon tersebut. Perkiraan keramaian berdasarkan data
            {' '}
            <em>historical</em>
          </p>
        </div>
      )}
    </BottomSheet>,
    document.body
  )
}
