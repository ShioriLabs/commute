import { parse } from 'opentype.js'
import type { Scene } from '../scene/build-scene'
import type { FontName } from '../scene/text'
import { outlines, type Fonts } from './outline'
import { toPdf } from './pdf'
import { toSvg } from './svg'

const FILES: Record<FontName, string> = {
  'narrow': new URL('../../scripts/fonts/PT_Sans-Narrow-Web-Regular.ttf', import.meta.url).href,
  'narrow-bold': new URL('../../scripts/fonts/PT_Sans-Narrow-Web-Bold.ttf', import.meta.url).href,
  'bold': new URL('../../scripts/fonts/PT_Sans-Web-Bold.ttf', import.meta.url).href,
  'italic': new URL('../../scripts/fonts/PT_Sans-Web-Italic.ttf', import.meta.url).href,
  'bold-italic': new URL('../../scripts/fonts/PT_Sans-Web-BoldItalic.ttf', import.meta.url).href
}

let fonts: Promise<Fonts> | null = null

async function loadFonts(): Promise<Fonts> {
  const loaded = await Promise.all(Object.entries(FILES).map(async ([name, url]) => {
    const response = await fetch(url)
    if (!response.ok) throw new Error('The fonts could not be loaded')
    return [name, parse(await response.arrayBuffer())]
  }))
  return Object.fromEntries(loaded) as Fonts
}

/** Text is saved as shapes, so the file looks the same without the fonts. */
export async function exportVector(kind: 'svg' | 'pdf', scene: Scene, title: string): Promise<Blob> {
  if (!scene.page) throw new Error('There is nothing to export yet')
  // A failed download is forgotten, so the next export tries again.
  fonts ??= loadFonts().catch((e: unknown) => {
    fonts = null
    throw e
  })
  const paths = outlines(scene.shapes, await fonts)
  return kind === 'svg'
    ? new Blob([toSvg(paths, scene.page, title)], { type: 'image/svg+xml' })
    : new Blob([await toPdf(paths, scene.page, title)], { type: 'application/pdf' })
}
