// Exponential backoff with jitter, used to schedule the next retry of a failed job.
//
// Formula: delay = min(BASE_MS * 2^(attemptNumber - 1), MAX_MS), then ±20% jitter.
// `attemptNumber` is 1-indexed (the upcoming attempt number, not the previous one).
// `now` and `random` are injectable so tests can mock them.

export const BASE_DELAY_MS = 30_000;            // 30s
export const MAX_DELAY_MS = 60 * 60 * 1000;     // 1h
export const JITTER_RATIO = 0.2;                // ±20%

export function backoffDelayMs(
  attemptNumber: number,
  random: () => number = Math.random
): number {
  if (attemptNumber < 1) return 0;
  const exp = Math.min(BASE_DELAY_MS * 2 ** (attemptNumber - 1), MAX_DELAY_MS);
  // random() ∈ [0, 1) → jitter factor ∈ [-1, +1) scaled by JITTER_RATIO
  const jitter = exp * JITTER_RATIO * (random() * 2 - 1);
  return Math.max(0, Math.floor(exp + jitter));
}

export function nextRetryAt(
  attemptNumber: number,
  now: Date = new Date(),
  random: () => number = Math.random
): Date {
  return new Date(now.getTime() + backoffDelayMs(attemptNumber, random));
}
