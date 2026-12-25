/*
 * The one address a page is indexed under. Shared by the app (Google indexes the
 * rendered page) and functions/_middleware.ts, so keep it free of imports.
 *
 * Without one, Google picked `/fare?to=KCI-RW`, a "Ke Sini" link, as the fare
 * page: people searching "cek tarif krl" landed on Rawa Buaya already filled in.
 */
export function canonicalPath(pathname: string, search: string): string {
  const path = pathname.replace(/\/+$/, '') || '/'
  if (path !== '/fare') return path
  // A whole pair is a page of its own; one end, a payment method or a picked route isn't.
  const params = new URLSearchParams(search)
  const from = params.get('from')
  const to = params.get('to')
  return from && to ? `/fare?${new URLSearchParams({ from, to })}` : '/fare'
}
