/** How to report a security problem, as RFC 9116 asks. Built per request, so `Expires` never lapses. */

const PATHS = new Set(['/.well-known/security.txt', '/security.txt'])
const VALID_FOR_MS = 180 * 86_400_000

export function securityTxt(now = new Date()): string {
  // Whole seconds; some parsers reject milliseconds.
  const expires = new Date(now.getTime() + VALID_FOR_MS).toISOString().replace(/\.\d+Z$/, 'Z')
  return `# Found a real problem? Thank you, please tell us.
# Verify what you found before you report it. There is no paid bug bounty.
Contact: mailto:hai@shiorilabs.id
Expires: ${expires}
Preferred-Languages: id, en
Canonical: https://commute.shiorilabs.id/.well-known/security.txt
Canonical: https://api.commute.shiorilabs.id/.well-known/security.txt
`
}

/** The file for its path, or null for any other. */
export function securityTxtResponse(pathname: string, method = 'GET'): Response | null {
  if (!PATHS.has(pathname)) return null
  return new Response(method === 'HEAD' ? null : securityTxt(), {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'public, max-age=86400'
    }
  })
}
