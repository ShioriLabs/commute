#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import zlib from 'node:zlib'
import { type CollectConfig, collectConfig } from './config.ts'
import { hourFileName } from './days.ts'
import { createFrameParser, decodeEvent, toTuples } from './sse.ts'

// Collect the relay's TJ feed into snap-YYYYMMDD-HH.ndjson.gz, one gzip member per line. The relay
// closes each stream after a snapshot or two, so reconnect without logging an outage.

const DEFAULT_TICK_MS = 5_000
/** Treat a tick this late as a suspend. */
const SLEEP_JUMP_MS = 20_000
const BACKOFF_START_MS = 1_000
const BACKOFF_CAP_MS = 15_000
/** Reconnect delay after a stream that delivered data. */
const RECONNECT_AFTER_DATA_MS = 250
/** Log once per this many snapshots (about an hour). */
const SNAPSHOT_LOG_EVERY = 120

export interface CollectorDeps {
  log: (message: string) => void
  now: () => number
}

export interface Collector {
  /** Stop reconnecting, abort the stream and wait for the loop to exit. */
  stop(): Promise<void>
}

const defaultDeps: CollectorDeps = {
  log: message => console.log(`${new Date().toISOString()} ${message}`),
  now: () => Date.now()
}

export function startCollector(config: CollectConfig, deps: CollectorDeps = defaultDeps): Collector {
  const { log, now } = deps
  fs.mkdirSync(config.dataDir, { recursive: true })

  const write = (record: object, atMs: number) => {
    fs.appendFileSync(path.join(config.dataDir, hourFileName(atMs)), zlib.gzipSync(JSON.stringify(record) + '\n'))
  }

  let stopped = false
  let controller: AbortController | null = null
  let backoff = BACKOFF_START_MS
  let lastEventAt = now()
  let lastTick = now()
  // When the last snapshot arrived.
  let lastGoodAt: number | null = null
  let outageWhy: string | null = null
  let lastRaw: string | null = null
  let gotData = false
  let snapshots = 0

  const kick = (why: string) => {
    // Log once per outage.
    if (!outageWhy) {
      outageWhy = why
      log(`reconnecting: ${why}`)
    }
    controller?.abort(new Error(why))
  }

  const onPayload = (payload: string) => {
    const event = decodeEvent(payload)
    if (event.kind === 'connected') return
    if (event.kind === 'other') {
      log(`skip: event type ${event.type}`)
      return
    }
    gotData = true
    // Skip the relay's replay of its last broadcast.
    if (event.raw === lastRaw) return
    lastRaw = event.raw

    const t = now()
    if (lastGoodAt !== null && t - lastGoodAt > config.gapMs) {
      const why = outageWhy ?? 'slow'
      write({ k: 'gap', from: lastGoodAt, to: t, why }, t)
      log(`gap closed: ${Math.round((t - lastGoodAt) / 1000)}s (${why})`)
    }
    outageWhy = null
    const v = toTuples(event.vehicles)
    write({ k: 's', t, v }, t)
    lastGoodAt = t
    backoff = BACKOFF_START_MS
    if (snapshots++ % SNAPSHOT_LOG_EVERY === 0) log(`snapshot #${snapshots}: ${v.length} vehicles`)
  }

  const tick = setInterval(() => {
    const t = now()
    // Detect a suspend before the dead socket errors.
    if (t - lastTick > SLEEP_JUMP_MS) kick(`clock jump ${Math.round((t - lastTick) / 1000)}s (sleep/suspend?)`)
    else if (t - lastEventAt > config.idleMs) kick(`idle ${Math.round((t - lastEventAt) / 1000)}s`)
    lastTick = t
  }, config.tickMs ?? DEFAULT_TICK_MS)

  const connectOnce = async () => {
    controller = new AbortController()
    lastEventAt = now()
    gotData = false
    const res = await fetch(config.feedUrl, {
      headers: { 'accept': 'text/event-stream', 'cache-control': 'no-cache' },
      signal: controller.signal
    })
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
    const parse = createFrameParser()
    const decoder = new TextDecoder()
    for await (const chunk of res.body) {
      lastEventAt = now()
      for (const payload of parse(decoder.decode(chunk, { stream: true }))) {
        try {
          onPayload(payload)
        } catch (err) {
          log(`bad event: ${(err as Error).message}`)
        }
      }
    }
    throw new Error('stream ended')
  }

  /** Interruptible, so stop() doesn't wait out a backoff. */
  let wake: (() => void) | null = null
  const sleep = (ms: number) => new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms)
    wake = () => {
      clearTimeout(timer)
      resolve()
    }
  })

  const loop = (async () => {
    write({ k: 'start', t: now(), feed: config.feedUrl }, now())
    log(`start: ${config.feedUrl} -> ${config.dataDir}`)
    while (!stopped) {
      try {
        await connectOnce()
      } catch (err) {
        if (stopped) break
        if (!gotData) {
          if (!outageWhy) outageWhy = (err as Error).message
          log(`disconnected: ${(err as Error).message}; retry in ${backoff / 1000}s`)
        }
      }
      if (stopped) break
      if (gotData) {
        await sleep(RECONNECT_AFTER_DATA_MS)
        continue
      }
      await sleep(backoff)
      backoff = Math.min(backoff * 2, BACKOFF_CAP_MS)
    }
  })()

  return {
    async stop() {
      stopped = true
      clearInterval(tick)
      controller?.abort(new Error('stopped'))
      wake?.()
      await loop
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const collector = startCollector(collectConfig())
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      void collector.stop().then(() => process.exit(0))
    })
  }
}
