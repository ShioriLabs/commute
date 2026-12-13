import { HouseIcon, MagnifyingGlassIcon } from '@phosphor-icons/react'
import { Link, useNavigate } from 'react-router'

/**
 * The 404 screen, rendered from root.tsx's ErrorBoundary.
 *
 * Deliberately not routed through the shared <EmptyState>, for the same reason
 * the map's error screens aren't: that component is an in-page block built
 * around a max-w-3xl column and a single retry button, and this is a
 * full-screen takeover with a primary and a secondary action.
 *
 * The ErrorBoundary replaces App and both layouts, so nothing else on this
 * screen navigates — the two links below are the only way out.
 *
 * "Ente nyasar?" is Betawi rather than the "kamu" the rest of the app uses. A
 * one-off on purpose: a dead link is the one moment where the app can afford a
 * joke, and the Jakarta register is the point. Do not propagate it elsewhere.
 */
export default function NotFound() {
  const navigate = useNavigate()
  // Home takes the dead link's place in history, then Temukan opens on top of
  // it, so Temukan's X (a history back) lands home instead of on this page.
  // Awaited: a second navigate fired at once cancels the replace.
  const openSearch = async (event: React.MouseEvent) => {
    event.preventDefault()
    await navigate('/', { replace: true })
    await navigate('/search')
  }

  return (
    <main
      className="min-h-dvh flex flex-col items-center justify-center px-8 py-6 bg-[#FFF8F8] text-center"
      aria-live="polite"
    >
      {/* max-h caps the art on short viewports (landscape phones) so the
          primary action stays above the fold instead of scrolling off. */}
      <picture>
        <source srcSet="/img/not_found.webp" type="image/webp" />
        <img
          src="/img/not_found.png"
          alt="Gambar orang kebingungan menggaruk kepala di depan gedung-gedung kota"
          className="w-40 h-40 max-h-[30dvh] object-contain"
        />
      </picture>
      {/* Same type as home's empty state. */}
      <h1 className="mt-4 text-xl font-bold leading-tight">Ente nyasar?</h1>
      <p className="mt-2 max-w-sm text-sm text-slate-600 text-balance">
        Tenang, kita semua pernah salah turun. Bedanya halaman ini emang kagak pernah ada
      </p>
      <div className="mt-6 flex flex-col items-center gap-2">
        <Link
          to="/"
          replace
          className="inline-flex items-center gap-2 rounded-full bg-[#F55875] text-white font-bold px-6 py-3"
        >
          <HouseIcon weight="bold" className="w-5 h-5" />
          Balik ke Beranda
        </Link>
        <Link
          to="/search"
          onClick={openSearch}
          className="inline-flex items-center gap-2 rounded-full bg-stone-100 text-slate-700 text-sm font-bold px-5 py-2.5"
        >
          <MagnifyingGlassIcon weight="bold" className="w-4 h-4" />
          Temukan Sesuatu
        </Link>
      </div>
    </main>
  )
}
