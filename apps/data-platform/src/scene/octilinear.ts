/** Octilinear (0/45/90°) routes on the lattice. */

export interface GridCell {
  col: number
  row: number
}

/** Each part is -1, 0 or 1. */
export interface Step {
  dc: number
  dr: number
}

function step(a: GridCell, b: GridCell): Step {
  return { dc: Math.sign(b.col - a.col), dr: Math.sign(b.row - a.row) }
}

function sameStep(a: Step | null, b: Step | null): boolean {
  return a !== null && b !== null && a.dc === b.dc && a.dr === b.dr
}

/** First step, or null for an empty route. */
function entryOf(cells: GridCell[]): Step | null {
  return cells.length > 1 ? step(cells[0]!, cells[1]!) : null
}

/** Last step, or null for an empty route. */
export function exitStep(cells: GridCell[]): Step | null {
  return cells.length > 1 ? step(cells[cells.length - 2]!, cells[cells.length - 1]!) : null
}

/** 45° turns between two steps, 0..4. */
function turnCost(a: Step | null, b: Step | null): number {
  if (a === null || b === null) return 4
  const angle = (s: Step): number => Math.atan2(s.dr, s.dc)
  const diff = Math.abs(angle(a) - angle(b))
  const wrapped = Math.min(diff, Math.PI * 2 - diff)
  return Math.round(wrapped / (Math.PI / 4))
}

/** Direction changes inside a route. */
function internalBends(cells: GridCell[]): number {
  let bends = 0
  let prev: Step | null = null
  for (let i = 1; i < cells.length; i++) {
    const d = step(cells[i - 1]!, cells[i]!)
    if (prev !== null && !sameStep(prev, d)) bends++
    prev = d
  }
  return bends
}

/** Diagonal first, then straight. */
function diagonalFirst(a: GridCell, b: GridCell): GridCell[] {
  const cells: GridCell[] = []
  let col = a.col
  let row = a.row
  const dc = Math.sign(b.col - col)
  const dr = Math.sign(b.row - row)
  const diag = Math.min(Math.abs(b.col - col), Math.abs(b.row - row))
  cells.push({ col, row })
  for (let i = 0; i < diag; i++) {
    col += dc
    row += dr
    cells.push({ col, row })
  }
  while (col !== b.col) {
    col += dc
    cells.push({ col, row })
  }
  while (row !== b.row) {
    row += dr
    cells.push({ col, row })
  }
  return cells
}

/** Straight first, then diagonal. */
function straightFirst(a: GridCell, b: GridCell): GridCell[] {
  const cells: GridCell[] = []
  let col = a.col
  let row = a.row
  const dc = Math.sign(b.col - col)
  const dr = Math.sign(b.row - row)
  const adc = Math.abs(b.col - col)
  const adr = Math.abs(b.row - row)
  const straight = Math.abs(adc - adr)
  cells.push({ col, row })
  if (adc > adr) {
    for (let i = 0; i < straight; i++) {
      col += dc
      cells.push({ col, row })
    }
  } else {
    for (let i = 0; i < straight; i++) {
      row += dr
      cells.push({ col, row })
    }
  }
  while (col !== b.col && row !== b.row) {
    col += dc
    row += dr
    cells.push({ col, row })
  }
  while (col !== b.col) {
    col += dc
    cells.push({ col, row })
  }
  while (row !== b.row) {
    row += dr
    cells.push({ col, row })
  }
  return cells
}

/**
 * Route between two cells, both included. `entryDir` continues the line's bearing, which avoids a
 * bend at every station; `exitDir` is for a run's start. With neither, goes diagonal first.
 */
export function octRoute(
  a: GridCell,
  b: GridCell,
  entryDir: Step | null = null,
  exitDir: Step | null = null
): GridCell[] {
  const diag = diagonalFirst(a, b)
  if (entryDir === null && exitDir === null) return diag
  const straight = straightFirst(a, b)
  if (entryDir === null) {
    // Pick the variant that ends closest to the outgoing bearing.
    const dTurn = turnCost(exitStep(diag), exitDir)
    const sTurn = turnCost(exitStep(straight), exitDir)
    if (dTurn !== sTurn) return dTurn < sTurn ? diag : straight
    return internalBends(diag) <= internalBends(straight) ? diag : straight
  }
  const diagContinues = sameStep(entryOf(diag), entryDir)
  const straightContinues = sameStep(entryOf(straight), entryDir)
  if (diagContinues && !straightContinues) return diag
  if (straightContinues && !diagContinues) return straight
  // Take the straighter one; diagonal first on a tie.
  return internalBends(diag) <= internalBends(straight) ? diag : straight
}

/** True where the route turns. */
export function isCorner(route: GridCell[], i: number): boolean {
  if (i <= 0 || i >= route.length - 1) return false
  const p = route[i - 1]!
  const c = route[i]!
  const n = route[i + 1]!
  return (
    Math.sign(c.col - p.col) !== Math.sign(n.col - c.col)
    || Math.sign(c.row - p.row) !== Math.sign(n.row - c.row)
  )
}
