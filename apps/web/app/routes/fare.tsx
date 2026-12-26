import clsx from 'clsx'
import FareSheet from '~/components/fare-sheet'
import { Dialog, DialogPanel } from '@headlessui/react'
import { useNavigate } from 'react-router'
import { readDismissContext, resolveDismiss } from '~/lib/sheet-route-dismiss'
import { useIsEmbed } from '~/hooks/use-is-embed'
import { FARE_PAGE_DESCRIPTION, FARE_PAGE_TITLE } from '~/lib/page-titles'

export function meta() {
  return [
    { title: FARE_PAGE_TITLE },
    { name: 'description', content: FARE_PAGE_DESCRIPTION }
  ]
}

export default function FarePage() {
  const navigate = useNavigate()
  const isEmbed = useIsEmbed()

  /** Not a modal over `/`, and Headless UI can close by itself. See app/lib/sheet-route-dismiss.ts. */
  const dismiss = () => {
    if (resolveDismiss(readDismissContext()) === 'back') navigate(-1)
  }

  return (
    <main data-ground>
      <Dialog open onClose={dismiss}>
        <DialogPanel
          transition
          // Keeps the picker's text out of Google's snippet.
          data-nosnippet
          // h-dvh, or a browser toolbar covers the end. h-screen when embedded, where dvh goes
          // stale. See use-is-embed.ts.
          className={clsx(
            'overflow-hidden relative w-screen mt-auto',
            isEmbed ? 'h-screen' : 'h-dvh'
          )}
        >
          <FareSheet />
        </DialogPanel>
      </Dialog>
    </main>
  )
}
