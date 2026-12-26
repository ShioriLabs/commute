import { useLayoutEffect, useRef, useState } from 'react'
import { previewCamera, type PreviewCamera } from 'utils/map-morph-camera'

/** The map's first camera for a box. Shared by every layer of the overlay, or they drift by a subpixel. */
export type SizedCamera = PreviewCamera & { w: number, h: number }

export function useMapCamera(): [React.RefObject<HTMLDivElement | null>, SizedCamera | null] {
  const ref = useRef<HTMLDivElement>(null)
  const [camera, setCamera] = useState<SizedCamera | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return

    const measure = () => setCamera({ ...previewCamera(el.clientWidth, el.clientHeight), w: el.clientWidth, h: el.clientHeight })
    measure()
    // Transforms don't change the layout size.
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return [ref, camera]
}
