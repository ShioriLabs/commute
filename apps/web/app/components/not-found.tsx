import { HouseIcon, MagnifyingGlassIcon } from '@phosphor-icons/react'
import { Link, useNavigate } from 'react-router'

/**
 * The 404 screen, for root.tsx's ErrorBoundary. The two links are the only way out. "Ente nyasar?"
 * is a one-off; don't use it elsewhere.
 */
export default function NotFound() {
  const navigate = useNavigate()
  /** Put home in history first, so Temukan's X lands there. Await it, or the second navigate cancels it. */
  const openSearch = async (event: React.MouseEvent) => {
    event.preventDefault()
    await navigate('/', { replace: true })
    await navigate('/search')
  }

  return (
    <main
      className="min-h-dvh flex flex-col items-center justify-center px-8 py-6 bg-canvas text-center"
      aria-live="polite"
    >
      {/* Cap the art, so the button stays visible on short screens. */}
      <picture>
        <source srcSet="/img/not_found.webp" type="image/webp" />
        <img
          src="/img/not_found.png"
          alt="Gambar orang kebingungan menggaruk kepala di depan gedung-gedung kota"
          className="w-40 h-40 max-h-[30dvh] object-contain"
        />
      </picture>
      {/* Match home's empty state. */}
      <h1 className="mt-4 text-xl font-bold leading-tight">Ente nyasar?</h1>
      <p className="mt-2 max-w-sm text-sm text-slate-600 text-balance">
        Tenang, kita semua pernah salah turun. Bedanya halaman ini emang kagak pernah ada
      </p>
      <div className="mt-6 flex flex-col items-center gap-2">
        <Link
          to="/"
          replace
          className="inline-flex items-center gap-2 rounded-full bg-brand text-white font-bold px-6 py-3"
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
