import { XIcon } from '@phosphor-icons/react'
import SearchContent from '~/components/search-sheet/search-content'
import { usePane } from '~/components/desktop-pane'
import { usePageClose } from '~/hooks/page-close'
import { SITE_DESCRIPTION } from '~/lib/build-mode'

export function meta() {
  return [
    { title: 'Cari Stasiun - Commute' },
    { name: 'description', content: SITE_DESCRIPTION }
  ]
}

// Standalone page for direct loads, and desktop home's pane (routes/home.tsx);
// the phone home opens the same content inside the morphing sheet (see nav-buttons/search-stations).
export default function SearchPage() {
  const pane = usePane()
  const close = usePageClose('/')
  const content = (
    <SearchContent
      inPane={!!pane}
      title={<h1 className="font-bold text-2xl leading-tight">Temukan</h1>}
      closeButton={(
        <button
          onClick={pane ? pane.close : close}
          aria-label="Tutup halaman pencarian"
          className="rounded-full leading-0 flex items-center justify-center w-8 h-8 cursor-pointer"
          aria-expanded="false"
          aria-controls="search-input"
        >
          <XIcon weight="bold" className="w-6 h-6" />
        </button>
      )}
    />
  )
  return pane ? content : <main className="h-dvh bg-ground">{content}</main>
}
