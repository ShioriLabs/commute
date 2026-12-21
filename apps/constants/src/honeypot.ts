/*
 * Scanner honeypot: paths that only vulnerability scanners and Shodan-style
 * bots ever request. Nothing in this repo serves any of them, so a hit is never
 * a rider. Shared by the API worker and the web Pages Function so both hosts
 * answer the same way.
 *
 * Every response is a 200, because a 404 is what tells a scanner to move on.
 * All credentials in the fake files are the public documentation examples.
 */

export type TrapKind = 'wordpress' | 'dbadmin' | 'admin' | 'env' | 'git' | 'probe'

export interface Trap {
  kind: TrapKind
}

export interface TrapResponse {
  status: 200
  contentType: string
  body: string
}

const RICKROLL_ID = 'dQw4w9WgXcQ'
const RICKROLL_URL = `https://www.youtube.com/watch?v=${RICKROLL_ID}`

const EXACT: Record<string, TrapKind> = {
  '/wp-login.php': 'wordpress',
  '/wp-admin': 'wordpress',
  '/xmlrpc.php': 'wordpress',
  '/wp-config.php': 'env',
  '/wp-config.php.bak': 'env',
  '/phpmyadmin': 'dbadmin',
  '/pma': 'dbadmin',
  '/adminer.php': 'dbadmin',
  '/mysql': 'dbadmin',
  '/admin': 'admin',
  '/admin.php': 'admin',
  '/administrator': 'admin',
  '/cpanel': 'admin',
  '/login.php': 'admin',
  '/manager/html': 'admin',
  '/user/login': 'admin',
  '/.env': 'env',
  '/.env.local': 'env',
  '/.env.production': 'env',
  '/.env.development': 'env',
  '/.env.backup': 'env',
  '/.env.bak': 'env',
  '/config.json': 'env',
  '/config.php': 'env',
  '/.aws/credentials': 'env',
  '/.ssh/id_rsa': 'env',
  '/.git/config': 'git',
  '/.git/head': 'git',
  '/server-status': 'probe',
  '/actuator/env': 'probe',
  '/shell.php': 'probe',
  '/c99.php': 'probe',
  '/info.php': 'probe',
  '/phpinfo.php': 'probe'
}

// Anything beneath these is the same kind of trap as the directory itself.
const PREFIX: [prefix: string, kind: TrapKind][] = [
  ['/wp-admin/', 'wordpress'],
  ['/wp-content/', 'wordpress'],
  ['/wp-includes/', 'wordpress'],
  ['/phpmyadmin/', 'dbadmin'],
  ['/.git/', 'git'],
  ['/vendor/phpunit/', 'probe']
]

/** Paths for robots.txt, so well-behaved crawlers never see the fake pages. */
export const TRAP_ROBOTS_DISALLOW = [
  '/wp-admin', '/wp-login.php', '/wp-content/', '/wp-includes/', '/xmlrpc.php',
  '/phpmyadmin', '/admin', '/administrator', '/.env', '/.git/', '/.aws/'
]

export function matchTrap(pathname: string): Trap | null {
  let path = pathname.toLowerCase()
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1)
  const exact = EXACT[path]
  if (exact) return { kind: exact }
  for (const [prefix, kind] of PREFIX) {
    if (path.startsWith(prefix)) return { kind }
  }
  return null
}

const REVEAL_SCRIPT = `
document.addEventListener('submit',function(e){
  e.preventDefault();
  document.open();
  document.write('<!DOCTYPE html><title>Welcome</title><body style="margin:0;background:#000"><iframe src="https://www.youtube-nocookie.com/embed/${RICKROLL_ID}?autoplay=1&rel=0" allow="autoplay; encrypted-media; fullscreen" allowfullscreen style="border:0;position:fixed;inset:0;width:100%;height:100%"></iframe><noscript><a href="${RICKROLL_URL}">Continue</a></noscript>');
  document.close();
});`

function loginPage(title: string, heading: string, style: string, fields: string, button: string): string {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${title}</title>
<style>${style}</style></head><body>
<form method="post" action=""><h1>${heading}</h1>${fields}<button type="submit">${button}</button>
<noscript><p><a href="${RICKROLL_URL}">Continue</a></p></noscript></form>
<script>${REVEAL_SCRIPT}</script></body></html>`
}

const field = (label: string, name: string, type = 'text') =>
  `<label>${label}<input name="${name}" type="${type}" autocomplete="off"></label>`

const PAGES: Record<'wordpress' | 'dbadmin' | 'admin', () => string> = {
  wordpress: () => loginPage(
    'Log In &lsaquo; Site &#8212; WordPress',
    'Log In',
    'body{background:#f0f0f1;font:14px -apple-system,Segoe UI,sans-serif;color:#3c434a;display:flex;justify-content:center;padding-top:8vh}form{background:#fff;border:1px solid #c3c4c7;padding:26px 24px;width:272px;box-shadow:0 1px 3px rgba(0,0,0,.04)}h1{font-size:20px;margin:0 0 20px;text-align:center;font-weight:400}label{display:block;margin-bottom:16px}input{display:block;width:100%;box-sizing:border-box;margin-top:4px;padding:6px 8px;font-size:20px;border:1px solid #8c8f94;border-radius:4px}button{float:right;background:#2271b1;color:#fff;border:1px solid #2271b1;border-radius:3px;padding:4px 14px;font-size:13px;cursor:pointer}',
    field('Username or Email Address', 'log') + field('Password', 'pwd', 'password'),
    'Log In'
  ),
  dbadmin: () => loginPage(
    'phpMyAdmin',
    'Welcome to phpMyAdmin',
    'body{background:#fff;font:13px sans-serif;color:#444;display:flex;justify-content:center;padding-top:8vh}form{width:320px;border:1px solid #aaa;border-radius:4px;padding:20px;background:#f3f3f3}h1{font-size:20px;font-weight:400;margin:0 0 16px;color:#235a81}label{display:block;margin-bottom:12px}input{display:block;width:100%;box-sizing:border-box;margin-top:4px;padding:5px}button{background:#e8e8e8;border:1px solid #aaa;border-radius:3px;padding:5px 18px;cursor:pointer}',
    field('Username:', 'pma_username') + field('Password:', 'pma_password', 'password'),
    'Go'
  ),
  admin: () => loginPage(
    'Administration Login',
    'Administration',
    'body{background:#23282d;font:14px sans-serif;display:flex;justify-content:center;padding-top:10vh}form{background:#fff;padding:28px;width:300px;border-radius:4px}h1{font-size:18px;margin:0 0 20px}label{display:block;margin-bottom:14px}input{display:block;width:100%;box-sizing:border-box;margin-top:4px;padding:7px}button{background:#0073aa;color:#fff;border:0;border-radius:3px;padding:8px 18px;cursor:pointer}',
    field('Username', 'username') + field('Password', 'password', 'password'),
    'Sign in'
  )
}

const ENV_FILE = `# Production environment
APP_ENV=production
APP_DEBUG=false
APP_KEY=base64:bm90LWEtcmVhbC1rZXktanVzdC1hLWpva2U=
DB_CONNECTION=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_DATABASE=app
DB_USERNAME=root
DB_PASSWORD=hunter2
AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE
AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY
OPENAI_API_KEY=sk-proj-d33zNu7s-g1v3M3Fr33L1gm4
ANTHROPIC_API_KEY=sk-ant-api03-d33zNu7s-g1v3M3Fr33L1gm4
# admin panel recovery: ${RICKROLL_URL}
`

const GIT_FILE = `[core]
\trepositoryformatversion = 0
\tfilemode = true
\tbare = false
[remote "origin"]
\turl = ${RICKROLL_URL}
\tfetch = +refs/heads/*:refs/remotes/origin/*
[branch "main"]
\tremote = origin
\tmerge = refs/heads/main
`

export function renderTrap(trap: Trap): TrapResponse {
  switch (trap.kind) {
    case 'wordpress':
    case 'dbadmin':
    case 'admin':
      return { status: 200, contentType: 'text/html; charset=utf-8', body: PAGES[trap.kind]() }
    case 'git':
      return { status: 200, contentType: 'text/plain; charset=utf-8', body: GIT_FILE }
    case 'env':
      return { status: 200, contentType: 'text/plain; charset=utf-8', body: ENV_FILE }
    case 'probe':
      return {
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: PAGES.admin()
      }
  }
}

export function trapResponse(trap: Trap, method = 'GET'): Response {
  const { status, contentType, body } = renderTrap(trap)
  return new Response(method === 'HEAD' ? null : body, {
    status,
    headers: {
      'content-type': contentType,
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow'
    }
  })
}
