import { isLoop, segmentKey, type Line, type MapDoc } from './types'

/** The line itself, or the one it branches from. */
export const mainId = (line: Line) => line.branchOf ?? line.id

/** A line with all its branches, itself included, whichever of them is given. */
export const familyOf = (doc: MapDoc, line: Line) => doc.lines.filter(l => mainId(l) === mainId(line))

const isEnd = ({ path }: Line, node: string) => path[0] === node || path[path.length - 1] === node

/** Whether a line has no ends. A branch always has two: it leaves its line at one, even if it comes back to the same spot. */
export const isClosed = (line: Line) => !line.branchOf && isLoop(line.path)

/** The nodes right before and after `node` on a path. */
export const besideIn = (path: string[], node: string) =>
  path.flatMap((id, i) => id === node ? [path[i - 1], path[i + 1]] : []).filter(id => id !== undefined)

/** Whether `line` ends on `other` without a station, and both look the same. On the map they are one track there. */
const merges = (doc: MapDoc, line: Line, other: Line, node: string) =>
  line.id !== other.id && line.color === other.color && line.type === other.type
  && !isClosed(line) && isEnd(line, node) && !doc.nodes[node].station && other.path.includes(node)

/** Where a branch leaves its line, or a line merges into a similar one: the track that runs on there. */
export function joins(doc: MapDoc, line: Line, node: string): Line | null {
  if (!isEnd(line, node)) return null
  const others = line.branchOf ? doc.lines.filter(l => l.id !== line.id && mainId(l) === line.branchOf && l.path.includes(node)) : []
  return others.find(l => !l.branchOf || !isEnd(l, node))
    ?? doc.lines.find(l => merges(doc, line, l, node) && (isClosed(l) || !isEnd(l, node))) ?? null
}

/**
 * Keeps branches true after an edit: one level deep, looking like their line,
 * and only as long as their own track. One that no longer touches its line
 * becomes a line of its own. Mutates its argument.
 */
export function tieBranches(doc: MapDoc) {
  if (!doc.lines.some(l => l.branchOf)) return
  const byId = new Map(doc.lines.map(l => [l.id, l]))
  const heirs = new Map<string, string>()
  for (const line of doc.lines) {
    if (!line.branchOf) continue
    if (byId.has(line.branchOf)) continue
    // Its line is gone, so the first branch takes over.
    const heir = heirs.get(line.branchOf)
    if (heir) line.branchOf = heir
    else {
      heirs.set(line.branchOf, line.id)
      delete line.branchOf
    }
  }
  for (const line of doc.lines) {
    const seen = new Set([line.id])
    while (line.branchOf) {
      const above: string | undefined = byId.get(line.branchOf)!.branchOf
      if (!above) break
      if (seen.has(above)) delete line.branchOf
      else {
        seen.add(above)
        line.branchOf = above
      }
    }
  }

  for (const main of doc.lines.filter(l => !l.branchOf)) {
    const waiting = doc.lines.filter(l => l.branchOf === main.id)
    const nodes = new Set(main.path)
    const track = new Set(segmentsOf(main.path))
    // A branch can hang off another branch, so keep going while any of them connects.
    for (;;) {
      const i = waiting.findIndex(({ path }) => {
        const own = ownTrack(path, track)
        return own.length < 2 || nodes.has(own[0]) || nodes.has(own[own.length - 1])
      })
      if (i < 0) break
      const [branch] = waiting.splice(i, 1)
      branch.path = ownTrack(branch.path, track)
      Object.assign(branch, { code: main.code, color: main.color, type: main.type })
      for (const id of branch.path) nodes.add(id)
      for (const key of segmentsOf(branch.path)) track.add(key)
    }
    for (const branch of waiting) delete branch.branchOf
  }
}

const segmentsOf = (path: string[]) => path.slice(1).map((id, i) => segmentKey(path[i], id))

/** A path without the parts at either end that follow `track`. */
function ownTrack(path: string[], track: Set<string>): string[] {
  const keys = segmentsOf(path)
  const from = keys.findIndex(k => !track.has(k))
  if (from < 0) return []
  return path.slice(from, keys.findLastIndex(k => !track.has(k)) + 2)
}
