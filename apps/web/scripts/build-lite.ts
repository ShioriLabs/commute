/**
 * Build "Commute Lite", the map and fare pages for another host. `pnpm build:lite` makes a zip for
 * Apache, `pnpm build:lite:pages` a folder for Cloudflare Pages. LITE_API_BASE_URL overrides the
 * API. Overwrites build/client.
 */

import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { directorySize, zipDirectory } from './zip-dir'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const WEB_ROOT = path.resolve(SCRIPT_DIR, '..')
const CLIENT_DIR = path.join(WEB_ROOT, 'build', 'client')
const STAGE_DIR = path.join(WEB_ROOT, 'build', 'lite')
const ASSET_DIR = path.join(SCRIPT_DIR, 'assets', 'lite')

/** Never blank; it is fixed at build time. */
const API_BASE_URL = process.env.LITE_API_BASE_URL ?? 'https://api.commute.shiorilabs.id'

/** Commute's own. Keep in step with app/lib/build-mode.ts. */
const LITE_BRANDING = {
  name: 'Commute',
  shortName: 'Commute',
  // Its own id, so it installs as its own app.
  id: 'id.shiorilabs.commute.lite',
  // Describes the map and fare pages, not the whole app.
  description: 'Peta Integrasi Transportasi Jabodetabek'
}

type LiteHost = 'apache' | 'pages'

/** Removed for every host. */
const PRUNE_ALWAYS = [
  // Lite never registers one. See app/root.tsx.
  'service-worker.js'
]

/** Only for Cloudflare, so removed for Apache. */
const PRUNE_APACHE = [
  'wrangler.json',
  '_headers',
  '.assetsignore'
]

const prunePathsFor = (host: LiteHost) =>
  host === 'apache' ? [...PRUNE_ALWAYS, ...PRUNE_APACHE] : PRUNE_ALWAYS

/** `--host=pages` or `--host=apache`, the default. Throw on anything else. */
function parseHost(argv: string[]): LiteHost {
  const flag = argv.find(arg => arg.startsWith('--host'))
  if (!flag) return 'apache'
  const value = flag.includes('=') ? flag.split('=')[1] : argv[argv.indexOf(flag) + 1]
  if (value === 'pages' || value === 'apache') return value
  fail(`Unknown --host ${value ?? '(missing)'}. Expected 'pages' or 'apache'.`)
}

function fail(message: string): never {
  console.error(`\n  ${message}\n`)
  process.exit(1)
}

function countFiles(dir: string): number {
  let total = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    total += entry.isDirectory() ? countFiles(path.join(dir, entry.name)) : 1
  }
  return total
}

function mib(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function guardApiUrl(): void {
  if (/localhost|127\.0\.0\.1|\[::1\]/.test(API_BASE_URL)) {
    fail(
      `Refusing to package against ${API_BASE_URL}.\n`
      + '  The API URL is baked into the bundle at build time, so a localhost\n'
      + '  build reaches nothing once extracted. Set LITE_API_BASE_URL.'
    )
  }
  try {
    void new URL(API_BASE_URL)
  } catch {
    fail(`LITE_API_BASE_URL is not a valid URL: ${API_BASE_URL}`)
  }
}

function runBuild(host: LiteHost): void {
  console.log(`Building lite bundle for ${host} against ${API_BASE_URL} ...`)
  execFileSync('pnpm', ['exec', 'react-router', 'build'], {
    cwd: WEB_ROOT,
    stdio: 'inherit',
    // Set both, so scripts/lite-flag.ts and app/lib/build-mode.ts agree.
    env: {
      ...process.env,
      VITE_LITE: '1',
      VITE_LITE_HOST: host,
      LITE_HOST: host,
      VITE_API_BASE_URL: API_BASE_URL
    }
  })
}

function stage(host: LiteHost): void {
  rmSync(STAGE_DIR, { recursive: true, force: true })
  mkdirSync(STAGE_DIR, { recursive: true })
  cpSync(CLIENT_DIR, STAGE_DIR, { recursive: true })

  for (const relative of prunePathsFor(host)) {
    const target = path.join(STAGE_DIR, relative)
    if (existsSync(target)) {
      rmSync(target, { recursive: true, force: true })
      console.log(`  pruned ${relative}`)
    }
  }

  // The original names a sitemap this host lacks.
  writeFileSync(
    path.join(STAGE_DIR, 'robots.txt'),
    'User-agent: *\nAllow: /\n'
  )
}

function patchManifest(): void {
  const manifestPath = path.join(STAGE_DIR, 'manifest.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))

  manifest.name = LITE_BRANDING.name
  manifest.short_name = LITE_BRANDING.shortName
  manifest.id = LITE_BRANDING.id
  manifest.description = LITE_BRANDING.description
  // start_url stays '/', which is the map here.

  // Patched, never copied, so the icons stay the same.
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
}

/** Which build, map and API, for later bug reports. */
function provenance(): { packaged: string, app: string, tiles: string, api: string } {
  return {
    packaged: new Date().toISOString().slice(0, 10),
    app: JSON.parse(readFileSync(path.join(WEB_ROOT, 'package.json'), 'utf8')).version,
    tiles: JSON.parse(
      readFileSync(path.join(STAGE_DIR, 'maps', 'fdtj', 'manifest.json'), 'utf8')
    ).build,
    api: API_BASE_URL
  }
}

/** .htaccess and a README for Apache. Pages needs neither. */
function injectHostFiles(host: LiteHost): void {
  const stamp = provenance()

  if (host === 'pages') {
    // As a file, so curl can tell what is live.
    writeFileSync(
      path.join(STAGE_DIR, 'build-info.json'),
      `${JSON.stringify(stamp, null, 2)}\n`
    )
    return
  }

  cpSync(path.join(ASSET_DIR, '.htaccess'), path.join(STAGE_DIR, '.htaccess'))

  const block = [
    '<!--',
    'Build provenance',
    `  packaged:  ${stamp.packaged}`,
    `  app:       v${stamp.app}`,
    `  map tiles: ${stamp.tiles}`,
    `  API:       ${stamp.api}`,
    '-->'
  ].join('\n')

  const readme = readFileSync(path.join(ASSET_DIR, 'README-FDTJ.md'), 'utf8')
    .replace('<!-- BUILD_PROVENANCE -->', block)
  writeFileSync(path.join(STAGE_DIR, 'README-FDTJ.md'), readme)
}

/** Fail on a wrong bundle; nobody there can debug it. */
function verify(host: LiteHost): void {
  const problems: string[] = []
  const absent = (relative: string) => {
    if (existsSync(path.join(STAGE_DIR, relative))) problems.push(`should have been pruned: ${relative}`)
  }
  const present = (relative: string) => {
    if (!existsSync(path.join(STAGE_DIR, relative))) problems.push(`missing: ${relative}`)
  }

  for (const relative of prunePathsFor(host)) absent(relative)
  present('index.html')
  present('manifest.json')
  present(path.join('maps', 'fdtj', 'manifest.json'))

  if (host === 'apache') {
    present('.htaccess')
    present('README-FDTJ.md')
  } else {
    // Without these, tiles aren't cached and deep links are 404s.
    present('_headers')
    present('wrangler.json')
    present('build-info.json')
    absent('.htaccess')
  }

  // Must not exist, or it clashes with the rewrite.
  const settingsDir = path.join(STAGE_DIR, 'settings')
  if (existsSync(settingsDir) && countFiles(settingsDir) > 0) {
    problems.push('settings/ contains prerendered pages; prerender should be empty in lite')
  }

  // A partial copy would still build.
  const tileCount = countFiles(path.join(STAGE_DIR, 'maps', 'fdtj'))
  if (tileCount < 250) problems.push(`maps/fdtj has only ${tileCount} files, expected ~258`)

  // Nothing may register a service worker.
  const assetsDir = path.join(STAGE_DIR, 'assets')
  for (const entry of readdirSync(assetsDir)) {
    if (!entry.endsWith('.js')) continue
    if (readFileSync(path.join(assetsDir, entry), 'utf8').includes('service-worker.js')) {
      problems.push(`${entry} still references service-worker.js`)
    }
  }

  /** Check the API in the output, not the variable. */
  const bakedIn = readdirSync(assetsDir).some(entry =>
    entry.endsWith('.js') && readFileSync(path.join(assetsDir, entry), 'utf8').includes(API_BASE_URL)
  )
  if (!bakedIn) problems.push(`no bundle references ${API_BASE_URL}; the API URL may not have been baked in`)

  if (problems.length > 0) {
    fail(`Package failed verification:\n    - ${problems.join('\n    - ')}`)
  }
  console.log('  post-conditions OK')
}

/** For main() too. */
function zipName(): string {
  const version = JSON.parse(
    readFileSync(path.join(WEB_ROOT, 'package.json'), 'utf8')
  ).version
  return `commute-lite-v${version}-${new Date().toISOString().slice(0, 10)}.zip`
}

function archive(): string {
  const zipPath = path.join(WEB_ROOT, 'build', zipName())

  rmSync(zipPath, { force: true })
  // In JS, since `zip` is often missing. Paths are relative to the folder.
  zipDirectory(STAGE_DIR, zipPath)
  return zipPath
}

function main(): void {
  const host = parseHost(process.argv.slice(2))

  guardApiUrl()
  runBuild(host)
  stage(host)
  patchManifest()
  injectHostFiles(host)
  verify(host)

  const summary = [
    '',
    // Pages deploys the folder.
    host === 'pages'
      ? `  ${path.relative(WEB_ROOT, STAGE_DIR)}`
      : `  ${path.relative(WEB_ROOT, archive())}`
  ]

  if (host === 'pages') {
    summary.push(`  ${countFiles(STAGE_DIR)} files, ${mib(directorySize(STAGE_DIR))}`)
    summary.push(`  API: ${API_BASE_URL}`)
    summary.push('')
    summary.push(`  Deploy: pnpm dlx wrangler pages deploy ${path.relative(WEB_ROOT, STAGE_DIR)}`)
  } else {
    const zipPath = path.join(WEB_ROOT, 'build', zipName())
    summary.push(
      `  ${countFiles(STAGE_DIR)} files, ${mib(directorySize(STAGE_DIR))} unpacked, ${mib(statSync(zipPath).size)} zipped`
    )
    summary.push(`  API: ${API_BASE_URL}`)
  }
  summary.push('')
  console.log(summary.join('\n'))
}

main()
