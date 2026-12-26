/** The address to index a page under. Shared with functions/_middleware.ts, so never import anything here. */
export function canonicalPath(pathname: string, search: string): string {
  const path = pathname.replace(/\/+$/, '') || '/'
  if (path !== '/fare') return path
  // Only a full pair is its own page.
  const params = new URLSearchParams(search)
  const from = params.get('from')
  const to = params.get('to')
  return from && to ? `/fare?${new URLSearchParams({ from, to })}` : '/fare'
}
