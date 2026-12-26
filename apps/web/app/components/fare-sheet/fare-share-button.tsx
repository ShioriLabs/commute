import { useState } from 'react'
import { ShareNetworkIcon } from '@phosphor-icons/react'
import { buildFareShareUrl } from 'utils/fare-url'
import type { FareCriteria } from 'utils/fare-criteria'

interface Props {
  fromId: string | null | undefined
  toId: string | null | undefined
  criteria: FareCriteria
  /** The route on screen, from utils/journey-key.ts. Without it, the link shares only the pair. */
  journeyKey?: string | null
  /** Replaces the default button style. */
  className?: string
}

/**
 * Share the pair as a /fare link. Build it from ids; the page may be /search or /map. Nothing until
 * both are set.
 */
export default function FareShareButton({ fromId, toId, criteria, journeyKey, className }: Props) {
  const [copied, setCopied] = useState(false)

  if (!fromId || !toId) return null

  const handleShare = async () => {
    const url = buildFareShareUrl(fromId, toId, window.location.origin, criteria, journeyKey)
    if (!url) return

    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Cek Tarif Commute',
          url
        })
        return
      } catch {
        // Cancelled or failed: copy instead.
      }
    }

    await navigator.clipboard.writeText(url)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <button
      type="button"
      onClick={handleShare}
      aria-label="Bagikan rute ini"
      className={className ?? 'rounded-full leading-0 flex items-center justify-center w-8 h-8 cursor-pointer'}
    >
      {copied
        ? <span className="text-[10px] font-bold text-green-600">✓</span>
        : <ShareNetworkIcon weight="bold" className="w-6 h-6" />}
    </button>
  )
}
