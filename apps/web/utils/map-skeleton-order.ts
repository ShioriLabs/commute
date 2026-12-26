/**
 * The order the loading animation draws the lines in, outward from Manggarai. A stroke grows from
 * its first point, so some are reversed, and one through Manggarai is split.
 */

export interface SkeletonStroke {
  c: string
  w: number
  cx: number
  cy: number
  d: string
}

export interface OrderedStroke {
  c: string
  w: number
  d: string
  delayMs: number
}

export interface SkeletonStation {
  x: number
  y: number
  r: number
  c: string
}

export interface OrderedStation extends SkeletonStation {
  delayMs: number
}

export interface SkeletonSpawn {
  /** As in map-skeleton.json. */
  c: string
  x: number
  y: number
  /** Join the strokes that follow into one. Only when the spawn ends the whole line. */
  chain?: boolean
}

type Point = [number, number]

/** Lines that grow from their own end. Copied from points.json; a test compares them. */
export const FDTJ_SPAWNS: readonly SkeletonSpawn[] = [
  // Bundaran HI. Chained, since the PDF splits the MRT in three.
  { c: '#CC1C4E', x: 3635.36081619927, y: 3493.8723452556296, chain: true },
  // Dukuh Atas, where both branches start. Chained, in case an edition splits them.
  { c: '#20693B', x: 3835.3879440387554, y: 3871.541068789468, chain: true },
  { c: '#294CA5', x: 3835.3879440387554, y: 3871.541068789468, chain: true },
  // Jatinegara, towards Kampung Bandan. Never chain it, or it takes the whole Cikarang line.
  { c: '#50C3F1', x: 5985.446268073702, y: 4119.887766850177 }
]

/** Only when at a stroke's end. Merely near would match lines that pass through. */
const SPAWN_RADIUS = 150

/** Real joins are 0 and 40 apart. */
const JOIN_RADIUS = 60

/** Only `M12 34L56 78`, with whole numbers. */
export function parsePath(d: string): Point[] {
  const points: Point[] = []
  for (const match of d.matchAll(/(-?\d+) (-?\d+)/g)) {
    points.push([Number(match[1]), Number(match[2])])
  }
  return points
}

export function serializePath(points: readonly Point[]): string {
  return 'M' + points.map(([x, y]) => `${x} ${y}`).join('L')
}

function distanceSquared(p: Point, x: number, y: number): number {
  return (p[0] - x) ** 2 + (p[1] - y) ** 2
}

/** Editions shift the hexes slightly. Lines differ by about 30. */
const COLOUR_TOLERANCE = 8

function channels(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!m) return null
  return [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)]
}

export function sameColour(a: string, b: string): boolean {
  if (a === b) return true
  const ca = channels(a)
  const cb = channels(b)
  if (!ca || !cb) return false
  return ca.every((v, i) => Math.abs(v - cb[i]!) <= COLOUR_TOLERANCE)
}

/** So both halves grow away from Manggarai. Both keep the shared point. */
function splitAtNearest(points: Point[], x: number, y: number): Point[][] {
  let nearest = 0
  let best = Infinity
  for (let i = 0; i < points.length; i++) {
    const d = distanceSquared(points[i], x, y)
    if (d < best) {
      best = d
      nearest = i
    }
  }
  if (nearest === 0 || nearest === points.length - 1) return [points]
  return [points.slice(0, nearest + 1), points.slice(nearest)]
}

/** At an end, never just near. */
function touchesSpawn(points: readonly Point[], spawn: SkeletonSpawn): boolean {
  const limit = SPAWN_RADIUS ** 2
  return [points[0], points[points.length - 1]]
    .some(end => distanceSquared(end, spawn.x, spawn.y) <= limit)
}

/** The spawn at one of its ends. */
function findSpawn(
  colour: string,
  points: readonly Point[],
  spawns: readonly SkeletonSpawn[]
): SkeletonSpawn | null {
  return spawns.find(spawn => sameColour(spawn.c, colour) && touchesSpawn(points, spawn)) ?? null
}

/** Join the strokes of one colour that follow. The PDF splits lines at random. */
function chainFrom(
  head: Point[],
  pool: readonly { index: number, points: Point[] }[]
): { points: Point[], used: number[] } {
  const chained = [...head]
  const remaining = [...pool]
  const used: number[] = []

  for (;;) {
    const tail = chained[chained.length - 1]
    let pick = -1
    let reversed = false
    let best = JOIN_RADIUS ** 2

    remaining.forEach((candidate, i) => {
      const atStart = distanceSquared(candidate.points[0], tail[0], tail[1])
      const atEnd = distanceSquared(candidate.points[candidate.points.length - 1], tail[0], tail[1])
      if (atStart < best) {
        best = atStart
        pick = i
        reversed = false
      }
      if (atEnd < best) {
        best = atEnd
        pick = i
        reversed = true
      }
    })

    if (pick === -1) return { points: chained, used }
    const [next] = remaining.splice(pick, 1)
    used.push(next.index)
    const oriented = reversed ? [...next.points].reverse() : next.points
    // Drop a shared point, but keep a short gap.
    chained.push(...(best === 0 ? oriented.slice(1) : oriented))
  }
}

/** So it is drawn outward. */
function orient(points: Point[], x: number, y: number): Point[] {
  const head = distanceSquared(points[0], x, y)
  const tail = distanceSquared(points[points.length - 1], x, y)
  return head <= tail ? points : [...points].reverse()
}

/** One corridor at a time, nearest first, spread over spanMs. */
export function orderSkeleton(
  strokes: readonly SkeletonStroke[],
  anchorX: number,
  anchorY: number,
  spanMs: number,
  spawns: readonly SkeletonSpawn[] = FDTJ_SPAWNS
): OrderedStroke[] {
  const parsed = strokes
    .map(stroke => ({ c: stroke.c, w: stroke.w, points: parsePath(stroke.d) }))
    .filter(stroke => stroke.points.length >= 2)

  const pieces: { c: string, w: number, points: Point[], near: number }[] = []
  const claimed = new Set<number>()

  const emit = (c: string, w: number, points: Point[]) => {
    pieces.push({
      c,
      w,
      points,
      near: Math.min(...points.map(p => distanceSquared(p, anchorX, anchorY)))
    })
  }

  // First, since they take their neighbours.
  for (const spawn of spawns) {
    if (!spawn.chain) continue
    const headIndex = parsed.findIndex((stroke, index) =>
      !claimed.has(index) && sameColour(stroke.c, spawn.c) && touchesSpawn(stroke.points, spawn))
    if (headIndex === -1) continue

    const head = parsed[headIndex]
    claimed.add(headIndex)
    const pool = parsed
      .map((stroke, index) => ({ index, points: stroke.points, c: stroke.c, w: stroke.w }))
      .filter(entry => !claimed.has(entry.index) && sameColour(entry.c, head.c) && entry.w === head.w)

    const { points, used } = chainFrom(orient(head.points, spawn.x, spawn.y), pool)
    for (const index of used) claimed.add(index)
    emit(head.c, head.w, points)
  }

  parsed.forEach((stroke, index) => {
    if (claimed.has(index)) return

    // The line's own start. The delays still follow Manggarai.
    const spawn = findSpawn(stroke.c, stroke.points, spawns)
    const originX = spawn ? spawn.x : anchorX
    const originY = spawn ? spawn.y : anchorY

    // A spawn is an end, so never split there.
    const parts = spawn ? [stroke.points] : splitAtNearest(stroke.points, originX, originY)

    for (const part of parts) {
      if (part.length < 2) continue
      emit(stroke.c, stroke.w, orient(part, originX, originY))
    }
  })

  const groupKey = (piece: { c: string, w: number }) => `${piece.c}|${piece.w}`
  const groupNear = new Map<string, number>()
  for (const piece of pieces) {
    const key = groupKey(piece)
    groupNear.set(key, Math.min(groupNear.get(key) ?? Infinity, piece.near))
  }

  const ranked = [...groupNear.entries()].sort((a, b) => a[1] - b[1])
  const rankOf = new Map(ranked.map(([key], index) => [key, index]))
  // Avoid dividing by zero, which stops every animation.
  const divisor = Math.max(1, ranked.length - 1)

  return pieces.map(piece => ({
    c: piece.c,
    w: piece.w,
    d: serializePath(piece.points),
    delayMs: (rankOf.get(groupKey(piece))! / divisor) * spanMs
  }))
}

/** And how far along ab it is. */
function projectOnSegment(p: Point, a: Point, b: Point): { distance: number, along: number } {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const lengthSquared = dx * dx + dy * dy
  if (lengthSquared === 0) return { distance: Math.hypot(p[0] - a[0], p[1] - a[1]), along: 0 }
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSquared))
  const distance = Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
  return { distance, along: t * Math.sqrt(lengthSquared) }
}

/** Each marker appears when its line reaches it. */
export function orderStations(
  stations: readonly SkeletonStation[],
  strokes: readonly OrderedStroke[],
  strokeMs: number
): OrderedStation[] {
  const lines = strokes.map((stroke) => {
    const points = parsePath(stroke.d)
    let total = 0
    const cumulative = [0]
    for (let i = 1; i < points.length; i++) {
      total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])
      cumulative.push(total)
    }
    return { c: stroke.c, delayMs: stroke.delayMs, points, cumulative, total }
  })

  const ordered: OrderedStation[] = []

  for (const station of stations) {
    let best = Infinity
    let delayMs: number | null = null

    for (const line of lines) {
      if (line.c !== station.c || line.total === 0) continue
      for (let i = 0; i < line.points.length - 1; i++) {
        const hit = projectOnSegment([station.x, station.y], line.points[i], line.points[i + 1])
        if (hit.distance >= best) continue
        best = hit.distance
        delayMs = line.delayMs + ((line.cumulative[i] + hit.along) / line.total) * strokeMs
      }
    }

    // Left out when its line is missing.
    if (delayMs !== null) ordered.push({ ...station, delayMs })
  }

  return ordered
}
