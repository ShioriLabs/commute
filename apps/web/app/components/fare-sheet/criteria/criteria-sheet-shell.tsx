import type { ReactNode } from 'react'
import { Dialog, DialogBackdrop, DialogPanel, DialogTitle } from '@headlessui/react'
import { XIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import { useDialogKey } from '~/hooks/dialog-key'
import { useIsEmbed } from '~/hooks/use-is-embed'

interface Props {
  open: boolean
  /** Heading, also used in the close button's name. */
  title: string
  onClose: () => void
  children: ReactNode
}

/**
 * The shell every criteria sheet shares. A Headless UI Dialog, not BottomSheet: that one is
 * non-modal, sits lower and scrolls by hand. Never autofocus here.
 */
export default function CriteriaSheetShell({ open, title, onClose, children }: Props) {
  const isEmbed = useIsEmbed()
  const dialogKey = useDialogKey(open, 600)

  return (
    <Dialog key={dialogKey} open={open} onClose={onClose} className="relative z-modal">
      <DialogBackdrop transition className="fixed inset-0 bg-slate-950/25 duration-300 ease-out data-closed:opacity-0" />
      <div className="fixed inset-0 flex w-screen items-end">
        <DialogPanel
          transition
          className={clsx(
            'bg-ground w-screen overflow-y-auto rounded-t-3xl will-change-transform transition duration-300 ease-ios-spring data-closed:translate-y-full',
            isEmbed ? 'max-h-[85vh]' : 'max-h-[85dvh]'
          )}
        >
          <div className="max-w-3xl mx-auto">
            <div className="flex justify-center pt-2" aria-hidden><span className="w-10 h-1 rounded-full bg-slate-300" /></div>
            <div className="px-6 pt-3 pb-4 flex gap-3 items-center justify-between">
              <DialogTitle className="font-bold text-xl">{ title }</DialogTitle>
              <button
                type="button"
                onClick={onClose}
                aria-label={`Tutup ${title.toLowerCase()}`}
                className="rounded-full flex items-center justify-center w-8 h-8 bg-stone-100 text-slate-600 cursor-pointer"
              >
                <XIcon weight="bold" className="w-4 h-4" />
              </button>
            </div>
          </div>
          { children }
        </DialogPanel>
      </div>
    </Dialog>
  )
}
