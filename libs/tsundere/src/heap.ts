/*
 * A binary min-heap, used for Dijkstra's priority queue in `findRoute`.
 *
 * Replaces an O(V) linear scan over `dist` (O(V^2) search); the graph is 369
 * nodes and would grow again if the dormant TJ feeders are re-enabled. Gives
 * O(log V) pops and O(E log V) search.
 *
 * No decrease-key: Dijkstra pushes improved costs as new entries (lazy
 * deletion) and skips visited nodes on pop. Avoids tracking per-node heap
 * positions; duplicates are bounded by the edge count.
 *
 * Two parallel arrays instead of `{ item, priority }` objects avoid a wrapper
 * allocation per push in the router hot loop.
 */
export class MinHeap<T> {
  private readonly items: T[] = []
  private readonly priorities: number[] = []

  get size(): number {
    return this.items.length
  }

  push(item: T, priority: number): void {
    this.items.push(item)
    this.priorities.push(priority)
    this.bubbleUp(this.items.length - 1)
  }

  /** The lowest-priority item, or undefined when empty. */
  pop(): T | undefined {
    if (this.items.length === 0) return undefined
    const top = this.items[0]!
    const lastItem = this.items.pop()!
    const lastPriority = this.priorities.pop()!
    if (this.items.length > 0) {
      this.items[0] = lastItem
      this.priorities[0] = lastPriority
      this.sinkDown(0)
    }
    return top
  }

  private bubbleUp(start: number): void {
    let index = start
    const item = this.items[index]!
    const priority = this.priorities[index]!
    while (index > 0) {
      const parent = (index - 1) >> 1
      if (this.priorities[parent]! <= priority) break
      this.items[index] = this.items[parent]!
      this.priorities[index] = this.priorities[parent]!
      index = parent
    }
    this.items[index] = item
    this.priorities[index] = priority
  }

  private sinkDown(start: number): void {
    let index = start
    const length = this.items.length
    const item = this.items[index]!
    const priority = this.priorities[index]!
    for (;;) {
      const left = index * 2 + 1
      if (left >= length) break
      const right = left + 1
      // Descend toward the smaller child, so the parent ends up below both.
      const child = right < length && this.priorities[right]! < this.priorities[left]! ? right : left
      if (this.priorities[child]! >= priority) break
      this.items[index] = this.items[child]!
      this.priorities[index] = this.priorities[child]!
      index = child
    }
    this.items[index] = item
    this.priorities[index] = priority
  }
}
