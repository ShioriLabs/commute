/**
 * Binary min-heap for findRoute. No decrease-key: push a node again at its lower cost and skip
 * visited nodes on pop. Keep the two parallel arrays; they avoid an object per push.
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
      // Sink toward the smaller child.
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
