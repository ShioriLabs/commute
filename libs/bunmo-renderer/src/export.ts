import type { Scene } from './scene/build-scene'

export { exportPng, exportScales, exportSize } from './export/png'

/** The font reader is only downloaded once someone saves an SVG or PDF. */
export async function exportVector(kind: 'svg' | 'pdf', scene: Scene, title: string): Promise<Blob> {
  const vector = await import('./export/vector')
  return vector.exportVector(kind, scene, title)
}
