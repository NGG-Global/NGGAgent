/**
 * Simulated time for load tests. The coordinator's quota windows, provider latencies, the
 * participants' typing time and every server-suggested retry run on this clock, `speed` times
 * faster than real time, so a 30-minute workshop runs in about a minute. The database clock is
 * not accelerated: per-minute database limits are scaled by `speed` instead (see harness.ts).
 */
export class SimClock {
  private readonly realStart = Date.now();

  constructor(
    readonly speed: number,
    /** A fixed simulated start, so daily quota windows never cross midnight during a run. */
    readonly simStart = Date.parse('2026-12-01T08:00:00Z'),
  ) {}

  now = (): number => this.simStart + (Date.now() - this.realStart) * this.speed;

  /** Simulated milliseconds since the start. */
  elapsed(): number {
    return this.now() - this.simStart;
  }

  toReal(simMs: number): number {
    return Math.max(0, simMs / this.speed);
  }

  sleep(simMs: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, this.toReal(simMs)));
  }
}

/** A small seeded PRNG (mulberry32): the same seed gives the same sequence. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A stable number in [0, 1) for a string, so outcomes depend on the request, not on order. */
export function hashUnit(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1_000_000) / 1_000_000;
}

export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length)));
  return sorted[rank - 1] ?? null;
}
