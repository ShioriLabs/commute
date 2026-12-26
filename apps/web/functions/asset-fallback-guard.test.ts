import { describe, expect, it } from 'vitest'
import { isFallbackForAsset } from './_middleware'

// Too narrow and bad entries stay for 30 days; too broad and pages break.

describe('isFallbackForAsset', () => {
  it('catches the SPA fallback standing in for a missing module', () => {
    expect(isFallbackForAsset('/assets/manifest-f354457b.js', 'text/html; charset=utf-8')).toBe(true)
  })

  it('catches it for every hashed build output, not just js', () => {
    for (const path of [
      '/assets/root-BqYj6Vfo.css',
      '/assets/entry.client-BRQwpqQO.js',
      '/assets/worker-abc123.mjs',
      '/assets/points-rO0fVCwS.json',
      '/assets/root-abc.js.map'
    ]) {
      expect(isFallbackForAsset(path, 'text/html')).toBe(true)
    }
  })

  it('passes a real asset through untouched', () => {
    expect(isFallbackForAsset('/assets/entry.client-BRQwpqQO.js', 'application/javascript')).toBe(false)
    expect(isFallbackForAsset('/assets/root-BqYj6Vfo.css', 'text/css; charset=utf-8')).toBe(false)
  })

  // Pages are HTML.
  it('leaves navigations and non-asset paths alone', () => {
    for (const path of ['/', '/stations/KCI/BKST', '/settings/about', '/sitemap.xml', '/index.html']) {
      expect(isFallbackForAsset(path, 'text/html; charset=utf-8')).toBe(false)
    }
  })

  // The fallback never answers for these.
  it('ignores non-module assets like images and fonts', () => {
    expect(isFallbackForAsset('/assets/logotype-z-W_Cgf9.svg', 'text/html')).toBe(false)
    expect(isFallbackForAsset('/assets/inter-latin.woff2', 'text/html')).toBe(false)
  })

  it('tolerates a missing or odd content-type header', () => {
    expect(isFallbackForAsset('/assets/app-abc.js', null)).toBe(false)
    expect(isFallbackForAsset('/assets/app-abc.js', '')).toBe(false)
    // Both happen.
    expect(isFallbackForAsset('/assets/app-abc.js', '  TEXT/HTML; charset=utf-8')).toBe(true)
  })
})
