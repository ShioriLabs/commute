import clsx from 'clsx'
import { GUTTER_CLASS, RAIL_CENTER_PX, RAIL_WIDTH_PX } from './line-strip/station-row'

// Loading placeholders traced from the loaded layouts they stand in for, so a
// load swaps content in place instead of shoving the page.

const BAR = 'bg-slate-200 rounded'
const range = (n: number) => Array.from({ length: n }, (_, i) => i)

export interface TitleSkeletonShape {
  // MD roundels above the name: a station's lines, or a line's own roundel.
  roundels?: number
  // text-sm rows under the name: operator, summary, crowd forecast, "Jadwal Lengkap".
  lines?: number
}

// PageTitleBlock's stack: roundels, a text-3xl name, then its rows, on the block's gap-2.
export function PageTitleSkeleton({ roundels = 0, lines = 0 }: TitleSkeletonShape) {
  return (
    <div data-morph="skeleton" aria-hidden className="animate-pulse flex flex-col gap-2">
      {roundels > 0 && (
        <div className="flex gap-1">
          {range(roundels).map(i => <div key={i} className="w-9 h-9 rounded-full bg-slate-200/70" />)}
        </div>
      )}
      <div className="text-3xl leading-tight h-lh w-56 bg-slate-200/70 rounded-lg" />
      {range(lines).map(i => (
        <div key={i} className="text-sm h-lh flex items-center">
          <div className={clsx('h-3.5 bg-slate-200/70 rounded', i === 0 ? 'w-40' : 'w-32')} />
        </div>
      ))}
    </div>
  )
}

// A sheet's floating header: SM roundels over a text-xl name (station), an MD
// roundel beside it (line), with text-sm rows under the name.
export function SheetTitleSkeleton({ roundels = 0, beside = false, lines = 0 }: TitleSkeletonShape & { beside?: boolean }) {
  const name = (
    <div className="flex flex-col min-w-0">
      <div className="text-xl h-lh flex items-center"><div className="h-5 w-44 bg-slate-200 rounded-md" /></div>
      {range(lines).map(i => (
        <div key={i} className="text-sm h-lh flex items-center"><div className="h-3 w-28 bg-slate-200 rounded" /></div>
      ))}
    </div>
  )
  if (beside) {
    return (
      <div data-morph="skeleton" aria-hidden className="animate-pulse flex items-start gap-2">
        {roundels > 0 && <div className="w-9 h-9 shrink-0 rounded-full bg-slate-200" />}
        {name}
      </div>
    )
  }
  return (
    <div data-morph="skeleton" aria-hidden className="animate-pulse flex flex-col gap-1">
      {roundels > 0 && (
        <div className="flex gap-0.5">
          {range(roundels).map(i => <div key={i} className="w-6 h-6 rounded-full bg-slate-200" />)}
        </div>
      )}
      {name}
    </div>
  )
}

// LineStrip's rail: 44px rows (10px padding around a 24px name) on the strip's
// gutter, a few stops taller where transfer roundels hang under the name.
const STRIP_ROWS = [52, 40, 32, 44, 36, 48, 30, 40, 44, 34]
const STRIP_TRANSFERS = new Set([0, 4, 8])

export function LineStripSkeleton() {
  return (
    <div aria-hidden className="max-w-md mx-auto w-full relative animate-pulse">
      <span
        className="absolute bg-slate-200 rounded-full"
        style={{ left: RAIL_CENTER_PX - RAIL_WIDTH_PX / 2, width: RAIL_WIDTH_PX, top: 22, bottom: 22 }}
      />
      {STRIP_ROWS.map((width, i) => (
        <div key={i} className={`relative grid ${GUTTER_CLASS}`}>
          <div className="relative">
            <span
              className="absolute w-8 h-8 rounded-full border-4 border-slate-200 bg-ground"
              style={{ left: RAIL_CENTER_PX, top: 22, transform: 'translate(-50%, -50%)' }}
            />
          </div>
          <div className="pl-2 py-2.5 flex flex-col gap-1">
            <div className="h-6 flex items-center"><div className={BAR + ' h-4'} style={{ width: `${width}%` }} /></div>
            {STRIP_TRANSFERS.has(i) && (
              <div className="flex gap-0.5">
                {range(i === 0 ? 4 : 2).map(j => <div key={j} className="w-6 h-6 rounded-full bg-slate-200" />)}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

// FareResultCard: the summary plate (roundel, fare and duration; depart and
// arrive; the progress bar), the departure tabs over the ride's steps, the
// destination row, then the meta line.
export function FareResultSkeleton() {
  return (
    <div aria-hidden className="mt-6 animate-pulse">
      <div className="mt-2 rounded-xl border-2 border-stone-200/40 bg-stone-100/80 px-4 py-3">
        <div className="h-8 flex items-center gap-3">
          <div className="w-6 h-6 rounded-full bg-slate-200" />
          <div className={clsx(BAR, 'ml-auto h-6 w-36')} />
        </div>
        <div className="mt-2 h-5 flex items-center justify-between">
          <div className={clsx(BAR, 'h-3.5 w-32')} />
          <div className={clsx(BAR, 'h-3.5 w-20')} />
        </div>
        <div className="mt-3 h-3 rounded-full bg-slate-200" />
      </div>
      <div className="mt-4 flex gap-1.5 overflow-hidden">
        {range(4).map(i => <div key={i} className={clsx('h-22 w-24 shrink-0 rounded-t-xl', i === 0 ? 'bg-slate-200' : 'bg-stone-100')} />)}
      </div>
      <div className="h-44 rounded-xl rounded-tl-none bg-stone-100" />
      <div className="mt-3 h-13 rounded-xl bg-stone-100" />
      <div className="mt-6 px-4 h-5 flex items-center gap-3">
        {[14, 16, 16, 14].map((w, i) => <div key={i} className={BAR + ' h-3.5'} style={{ width: `${w * 4}px` }} />)}
      </div>
    </div>
  )
}

// HubContent: operator groups (an interchange like Manggarai has three), each a
// small caps label over a box of 48px rows.
export function HubContentSkeleton() {
  return (
    <div aria-hidden className="max-w-3xl mx-auto px-4 flex flex-col gap-4 animate-pulse">
      {[1, 1, 2].map((rows, group) => (
        <section key={group} className="flex flex-col gap-1.5">
          <div className="px-4 h-4 flex items-center gap-1.5">
            <div className="w-4 h-4 rounded bg-slate-200" />
            <div className={clsx(BAR, 'h-3 w-28')} />
          </div>
          <div className="rounded-2xl bg-stone-100 divide-y divide-ground">
            {range(rows).map(i => (
              <div key={i} className="px-4 py-3 flex items-center gap-3">
                <div className={clsx(BAR, 'h-4 w-36')} />
                <div className="ml-auto w-6 h-6 rounded-full bg-slate-200" />
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
