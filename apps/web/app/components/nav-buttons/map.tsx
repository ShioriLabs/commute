import { MapTrifoldIcon } from '@phosphor-icons/react'
import { Link } from 'react-router'
import { useEffect, useRef, type MouseEvent } from 'react'
import clsx from 'clsx'
import { MapCardThumbnail, useMapMorph } from '~/components/map-morph'
import { MapHotkeyHint } from '~/components/search-hotkey-hint'
import { useIsDesktop } from '~/hooks/is-desktop'
import { MAP_MANIFEST_URL, MAP_PREVIEW_URL } from '~/lib/map-assets'

interface Props {
  className?: string
}

export default function MapButton({ className }: Props) {
  const morph = useMapMorph()
  const isDesktop = useIsDesktop()

  // Warm the HTTP cache, so the map opens without a request.
  const warmedRef = useRef(false)
  const warmUp = () => {
    if (warmedRef.current) return
    warmedRef.current = true
    void fetch(MAP_MANIFEST_URL).catch(() => {})
    // Must be the URL MapPreviewBackdrop uses.
    void fetch(MAP_PREVIEW_URL).catch(() => {})
    // Load the skeleton early, or the draw is skipped.
    morph.prefetch()
  }

  // Touch has no hover, so warm the JS when idle. Leave the fetches for intent; the manifest expires.
  const morphPrefetch = morph.prefetch
  useEffect(() => {
    if (typeof requestIdleCallback !== 'function') {
      const timer = setTimeout(morphPrefetch, 2000)
      return () => clearTimeout(timer)
    }
    const idle = requestIdleCallback(morphPrefetch)
    return () => cancelIdleCallback(idle)
  }, [morphPrefetch])

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    // Plain left clicks only; the rest stay normal links.
    if (
      event.defaultPrevented
      || event.button !== 0
      || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
    ) return
    // Otherwise the Link navigates. The overlay's layout survives it.
    const owned = isDesktop ? morph.startAside(event.currentTarget, '/map') : morph.start(event.currentTarget, '/map')
    if (owned) event.preventDefault()
  }

  return (
    <Link
      to="/map"
      prefetch="intent"
      onPointerEnter={warmUp}
      onFocus={warmUp}
      onTouchStart={warmUp}
      onClick={handleClick}
      data-map-card
      className={clsx('bg-paper p-4 rounded-xl shadow-2xs w-screen h-screen max-w-42 max-h-32 border-2 border-card-edge flex flex-col relative overflow-clip select-none text-left cursor-pointer scale-100 lg:hover:scale-105 transition-transform transform-gpu ease-in-out shrink-0', className)}
    >
      <MapCardThumbnail />
      <MapHotkeyHint className="absolute top-4 right-4 z-[2] bg-slate-100 text-slate-700" />
      {/* Mutes the map. Part of the face, so the morph fades it. */}
      <div data-map-card-film className="absolute inset-0 bg-paper/85 backdrop-saturate-50 shadow-[inset_0_0_10px_6px_var(--color-paper)]" aria-hidden />
      <div className="absolute -bottom-5 -right-5 rounded-full bg-slate-100 p-4 z-[1]">
        <MapTrifoldIcon weight="fill" className="w-12 h-12 text-slate-700" />
      </div>
      <b className="z-[2]">
        Lihat
      </b>
      <span className="leading-tight z-[2]">
        Peta
        <br />
        Integrasi
      </span>
    </Link>
  )
}
