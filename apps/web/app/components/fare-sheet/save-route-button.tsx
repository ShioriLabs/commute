import { useEffect, useState } from 'react'
import { PushPinIcon } from '@phosphor-icons/react'
import { IS_LITE } from '~/lib/build-mode'
import { confirmUnsave } from 'utils/commute-places'
import { isRouteSaved, toggleSavedRoute } from 'utils/saved-stations'

interface Props {
  fromId: string | null | undefined
  toId: string | null | undefined
  /** Replaces the default button style. */
  className?: string
  /** Show the text too. */
  labelled?: boolean
}

/**
 * Pin the pair to home. One direction only, so a swap is a separate pin. Reads storage in an
 * effect, since the pair can change.
 */
export default function SaveRouteButton({ fromId, toId, className, labelled = false }: Props) {
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    setSaved(!!fromId && !!toId && fromId !== toId && isRouteSaved(fromId, toId))
  }, [fromId, toId])

  // Lite has no home page.
  if (IS_LITE || !fromId || !toId || fromId === toId) return null

  return (
    <button
      type="button"
      onClick={() => {
        if (!saved || confirmUnsave(fromId, toId)) setSaved(toggleSavedRoute(fromId, toId))
      }}
      aria-label={labelled ? undefined : saved ? 'Hapus rute ini dari beranda' : 'Simpan rute ini ke beranda'}
      aria-pressed={saved}
      data-saved={saved ? '' : undefined}
      className={className ?? 'rounded-full leading-0 flex items-center justify-center w-8 h-8 cursor-pointer'}
    >
      <PushPinIcon weight={saved ? 'fill' : 'bold'} className={labelled ? 'w-5 h-5' : 'w-6 h-6'} />
      {labelled ? (saved ? 'Tersimpan di beranda' : 'Simpan ke beranda') : null}
    </button>
  )
}
