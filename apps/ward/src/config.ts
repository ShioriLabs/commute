/** Environment for every ward entry point, validated at start. */

export interface CollectConfig {
  /**
   * The relay's TransJakarta SSE feed, never TJ's own services. Never commit it. See
   * docs/adr/ward-collector.md.
   */
  feedUrl: string
  dataDir: string
  /** Reconnect after this long without an event. */
  idleMs: number
  /** Record a `gap` after this long without a snapshot. */
  gapMs: number
  /** Watchdog tick. Shorten in tests only. */
  tickMs?: number
}

export interface R2Config {
  accountId: string
  accessKeyId: string
  secretAccessKey: string
  bucket: string
}

export interface CheckpointConfig {
  dataDir: string
  /** Absent on a dry run. */
  r2?: R2Config
  /** Days to keep a verified local archive. */
  keepArchiveDays: number
  /** URL to GET on success. */
  pingUrl?: string
}

type Env = Record<string, string | undefined>

function required(env: Env, name: string): string {
  const value = env[name]
  if (!value) throw new Error(`${name} is required`)
  return value
}

function numeric(env: Env, name: string, fallback: number): number {
  const raw = env[name]
  if (raw === undefined || raw === '') return fallback
  const value = Number(raw)
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a positive number, got ${raw}`)
  return value
}

export function collectConfig(env: Env = process.env): CollectConfig {
  return {
    feedUrl: required(env, 'WARD_FEED_URL'),
    dataDir: required(env, 'WARD_DATA_DIR'),
    idleMs: numeric(env, 'WARD_IDLE_MS', 45_000),
    gapMs: numeric(env, 'WARD_GAP_MS', 90_000)
  }
}

export function r2Config(env: Env = process.env): R2Config {
  return {
    accountId: required(env, 'R2_ACCOUNT_ID'),
    accessKeyId: required(env, 'R2_ACCESS_KEY_ID'),
    secretAccessKey: required(env, 'R2_SECRET_ACCESS_KEY'),
    bucket: env.R2_BUCKET || 'commute-ward'
  }
}

export function checkpointConfig(
  env: Env = process.env,
  options: { dataDir?: string, dryRun?: boolean } = {}
): CheckpointConfig {
  return {
    dataDir: options.dataDir ?? required(env, 'WARD_DATA_DIR'),
    r2: options.dryRun ? undefined : r2Config(env),
    keepArchiveDays: numeric(env, 'WARD_KEEP_ARCHIVE_DAYS', 30),
    pingUrl: env.WARD_PING_URL || undefined
  }
}
