/**
 * Write the tiles' hash into public/service-worker.js, which names its cache after it. Without
 * this, no client gets the new tiles. A pure function, for tests.
 */

const TILE_BUILD_RE = /^const TILE_BUILD = '[0-9a-f]*'$/m

export function stampServiceWorker(source: string, build: string): string {
  if (!TILE_BUILD_RE.test(source)) {
    throw new Error(
      'service-worker.js has no `const TILE_BUILD = \'...\'` line to stamp. '
      + 'If it was renamed or reformatted, update TILE_BUILD_RE to match — a '
      + 'silent no-op here is exactly how the cache name and the tiles drifted '
      + 'apart in the first place.'
    )
  }
  return source.replace(TILE_BUILD_RE, `const TILE_BUILD = '${build}'`)
}
