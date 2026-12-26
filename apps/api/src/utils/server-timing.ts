/** Server-Timing, to see on production where a request spends its time. */

/** One measured phase. */
interface Span {
  name: string
  ms: number
}

/** Two decimals; the fastest phase is under a millisecond. */
function formatMs(ms: number): string {
  return String(Number(ms.toFixed(2)))
}

/** Strip `;`, `,` and quotes, which would break the header. */
function sanitise(name: string): string {
  return name.replace(/[^A-Za-z0-9_-]/g, '')
}

export class ServerTiming {
  private readonly spans: Span[] = []

  /** Record a span measured elsewhere. */
  record(name: string, ms: number): void {
    this.spans.push({ name: sanitise(name), ms })
  }

  /** Time an async phase. Passes on its value or rejection. */
  async measure<T>(name: string, body: () => Promise<T>): Promise<T> {
    const start = performance.now()
    try {
      return await body()
    } finally {
      // Report slow failures too.
      this.record(name, performance.now() - start)
    }
  }

  /** Time a synchronous phase. */
  measureSync<T>(name: string, body: () => T): T {
    const start = performance.now()
    try {
      return body()
    } finally {
      this.record(name, performance.now() - start)
    }
  }

  /** The header value, or '' when empty. */
  header(): string {
    return this.spans.map(s => `${s.name};dur=${formatMs(s.ms)}`).join(', ')
  }
}
