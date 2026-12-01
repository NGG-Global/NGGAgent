/**
 * A per-isolate budget for upstream checks that fail. Forged or junk credentials should not be
 * able to make the Worker call Supabase Auth without limit: those calls leave from Cloudflare's
 * addresses and count toward the shared project's per-address Auth rate limits, which would then
 * refuse NGG's real sign-ins. Once `limit` checks have failed within the window, further checks
 * of unknown credentials are refused locally until the window moves on.
 *
 * This is a partial measure: a Worker runs in many isolates and each keeps its own budget. A
 * per-client limit would need a Cloudflare rate-limiting rule on a custom domain
 * (docs/SECURITY_REVIEW.md, M3).
 */
export class FailureBudget {
  private readonly failures: number[] = [];

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Whether another upstream check may be made now. */
  allows(): boolean {
    this.prune();
    return this.failures.length < this.limit;
  }

  recordFailure(): void {
    this.prune();
    this.failures.push(this.now());
  }

  private prune(): void {
    const since = this.now() - this.windowMs;
    while (this.failures.length > 0 && (this.failures[0] ?? 0) <= since) this.failures.shift();
  }
}
