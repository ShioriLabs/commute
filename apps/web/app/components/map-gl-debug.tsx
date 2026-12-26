import { useEffect, useState } from 'react'
import clsx from 'clsx'
import type { Renderer } from '../lib/map-renderer'
import type { RecoveryState } from '../lib/map-context-recovery'

/** Tools for GPU memory and context loss. Unlocked by 7 taps, since the installed app has no address bar. */
export interface MapGlDebugApi {
  /** Force a context loss, to test recovery. */
  lose(): void
  restore(): void
  isLost(): boolean
  /** Release tiles as if hidden. */
  releaseTiles(): void
  /** The camera, for scripts. */
  camera(): { tx: number, ty: number, scale: number }
  stats(): {
    kind: Renderer['kind'] | null
    count: number
    bytes: number
    megabytes: number
    epoch: number
    recovery: RecoveryState
    attempts: number
    contextLost: boolean
    /** Tiles waiting to load or upload. A deep queue means the limits are too tight. */
    queued: number
    ready: number
    /** Total ms in texImage2D and generateMipmap. */
    uploadMs: number
    /** 95th percentile frame time in ms. The mean hides stalls. */
    frameP95: number
  }
}

/** Put the API on `window`, for chrome://inspect. */
export function useMapGlDebugApi(enabled: boolean, api: MapGlDebugApi) {
  useEffect(() => {
    if (!enabled) return
    const target = window as unknown as { __mapDebug?: MapGlDebugApi }
    target.__mapDebug = api
    return () => {
      delete target.__mapDebug
    }
  }, [enabled, api])
}

interface PanelProps {
  api: MapGlDebugApi
}

/** The same on screen, for a phone alone. Exact for tiles only. */
export function MapGlDebugPanel({ api }: PanelProps) {
  const [stats, setStats] = useState(() => api.stats())

  useEffect(() => {
    const id = window.setInterval(() => setStats(api.stats()), 500)
    return () => window.clearInterval(id)
  }, [api])

  const recoveryLabel = stats.attempts > 0
    ? `${stats.recovery} ×${stats.attempts}`
    : stats.recovery

  return (
    <div data-dev-only className="absolute bottom-20 left-4 z-detail-surface rounded-lg bg-ink/85 text-white text-xs font-mono p-3 backdrop-blur pointer-events-auto select-none">
      <div className="flex gap-3">
        <span>{stats.kind ?? '—'}</span>
        <span>{`${stats.count} tiles`}</span>
        <span>{`${stats.megabytes.toFixed(0)} MiB`}</span>
      </div>
      <div className="mt-1 flex gap-3 text-slate-400">
        {/* Amber above 33 ms, a visible hitch. */}
        <span className={clsx(stats.frameP95 > 33 && 'text-amber-300')}>
          {`p95 ${stats.frameP95.toFixed(1)}ms`}
        </span>
        <span>{`up ${stats.uploadMs.toFixed(0)}ms`}</span>
        <span>{`q ${stats.queued}/${stats.ready}`}</span>
      </div>
      <div className="mt-1 flex gap-3 text-slate-400">
        <span>{`epoch ${stats.epoch}`}</span>
        <span className={clsx(stats.recovery !== 'idle' && 'text-amber-300')}>
          {recoveryLabel}
        </span>
        <span className={clsx(stats.contextLost && 'text-rose-400')}>
          {stats.contextLost ? 'lost' : 'ok'}
        </span>
      </div>
      <div className="mt-2 flex gap-2">
        <DebugButton onClick={() => api.lose()}>Lose</DebugButton>
        <DebugButton onClick={() => api.releaseTiles()}>Release</DebugButton>
      </div>
    </div>
  )
}

function DebugButton({ onClick, children }: { onClick: () => void, children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="px-2 py-1 rounded bg-white/15 hover:bg-white/25 cursor-pointer"
    >
      {children}
    </button>
  )
}
