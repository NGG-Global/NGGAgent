import { EvaluationResponseSchema } from '@ngg/shared';
import type { EvaluationResponse } from '@ngg/shared';
import { GatewayUnavailableError } from '../ai/gateway';
import type { CoordinatorClient } from '../ai/gateway';
import { AppError } from '../http/errors';

/**
 * Evaluation jobs (Phase 8): queued, resumable and never duplicated.
 *
 * The browser drives a job by calling the API again; the coordinator Durable Object holds the
 * job state and a lease, so only one request at a time can run an evaluation, and a request
 * that stops (closed tab, lost connection) is taken over when its lease ends. One job id per
 * session is shared by the participant and creator paths, and the database keeps at most one
 * result per session, so an evaluation is never stored twice.
 *
 * - No free capacity, a used-up free quota or a paused AI service: the job returns to the
 *   queue and the caller reports "pending" (never an invented report).
 * - A provider failure or unusable model output: retried later, at most
 *   EVALUATION_JOB_FAILURES times, then the job fails. A person can try again after
 *   RETRY_COOLDOWN_MS, which starts a fresh bounded cycle on the same job.
 */

export const EVALUATION_JOB_LEASE_MS = 90_000;
export const EVALUATION_JOB_FAILURES = 3;
export const RETRY_COOLDOWN_MS = 60_000;

const PAUSED_RETRY_MS = 60_000;
const FAILURE_RETRY_MS = 15_000;

export type JobCoordinator = Pick<
  CoordinatorClient,
  'jobSubmit' | 'jobClaim' | 'jobRelease' | 'jobRetry' | 'jobFinish'
>;

export type EvaluationJobOutcome =
  | { kind: 'ready'; report: EvaluationResponse }
  | { kind: 'pending'; status: 'queued' | 'running'; retryAfterMs: number }
  | { kind: 'failed' };

export function evaluationJobId(sessionId: string): string {
  return `evaluation:${sessionId}`;
}

const clamp = (ms: number | undefined, min: number, max: number, fallback: number) =>
  Math.min(max, Math.max(min, ms ?? fallback));

/** Whether an error means "try later" without counting a failure. */
function waitReason(error: unknown): number | null {
  if (!(error instanceof GatewayUnavailableError)) return null;
  switch (error.reason) {
    case 'capacity':
    case 'queue_full':
      return clamp(error.retryAfterMs, 2000, 30_000, 5000);
    case 'budget_exhausted':
      return clamp(error.retryAfterMs, 30_000, PAUSED_RETRY_MS, PAUSED_RETRY_MS);
    case 'kill_switch':
      return PAUSED_RETRY_MS;
    default:
      return null;
  }
}

/** Provider failures and unusable output: worth another, bounded attempt. */
function isTransient(error: unknown): boolean {
  if (error instanceof GatewayUnavailableError) {
    // A request no approved model can take (too large for its limits, none configured) will
    // not succeed by waiting: the job fails at once and the log says why.
    return !['no_model', 'no_coordinator', 'no_compatible_model', 'no_candidates'].includes(
      error.reason,
    );
  }
  return error instanceof AppError && error.code === 'ai_unavailable';
}

/**
 * Advances the evaluation job, submitting it first (idempotently) when `submit` carries its
 * payload. `work` runs the evaluation with the job's stored payload. The caller stores a
 * `ready` report; storing is idempotent, so a repeat after a crash is safe.
 */
export async function advanceEvaluationJob(
  coordinator: JobCoordinator,
  jobId: string,
  work: (payload: unknown) => Promise<EvaluationResponse>,
  options: { submit?: { payload: unknown }; retry?: boolean } = {},
): Promise<EvaluationJobOutcome> {
  if (options.submit) await coordinator.jobSubmit(jobId, 'evaluation', options.submit.payload);
  if (options.retry) await coordinator.jobRetry(jobId, RETRY_COOLDOWN_MS);
  const { claimed, job } = await coordinator.jobClaim(jobId, EVALUATION_JOB_LEASE_MS);
  if (!job) throw new AppError('not_found', 'Evaluation not found');
  if (!claimed) {
    if (job.status === 'done') {
      const stored = EvaluationResponseSchema.safeParse(job.result);
      return stored.success ? { kind: 'ready', report: stored.data } : { kind: 'failed' };
    }
    if (job.status === 'failed') return { kind: 'failed' };
    return { kind: 'pending', status: 'running', retryAfterMs: 3000 };
  }

  try {
    const report = await work(job.payload);
    await coordinator.jobFinish(jobId, { result: report });
    return { kind: 'ready', report };
  } catch (error) {
    const wait = waitReason(error);
    if (wait !== null) {
      await coordinator.jobRelease(jobId);
      return { kind: 'pending', status: 'queued', retryAfterMs: wait };
    }
    if (isTransient(error)) {
      const failures = (job.failures ?? 0) + 1;
      console.warn(JSON.stringify({ event: 'evaluation_attempt_failed', failures }));
      if (failures < EVALUATION_JOB_FAILURES) {
        await coordinator.jobRelease(jobId, { failed: true });
        return { kind: 'pending', status: 'queued', retryAfterMs: FAILURE_RETRY_MS };
      }
      await coordinator.jobFinish(jobId, { error: 'ai_unavailable' });
      return { kind: 'failed' };
    }
    console.warn(
      JSON.stringify({
        event: 'evaluation_failed',
        reason: error instanceof GatewayUnavailableError ? error.reason : 'error',
      }),
    );
    await coordinator.jobFinish(jobId, { error: 'failed' });
    throw error;
  }
}
