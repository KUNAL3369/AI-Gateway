import type { RetryPolicy } from "./policy.js";
import type { RetryError } from "./errors.js";

/**
 * The reason the last attempt failed.
 */
export type RetryFailureReason =
  | "MAX_ATTEMPTS_EXCEEDED"
  | "MAX_ELAPSED_TIME_EXCEEDED"
  | "CANCELLED"
  | "NON_RETRYABLE"
  | "RETRYABLE_ERROR";

/**
 * Immutable snapshot of the retry state at a point in time.
 */
export interface RetryContext {
  /**
   * Unique identifier for the request being retried.
   */
  readonly requestId: string;

  /**
   * The current attempt number (1-based).
   */
  readonly attempt: number;

  /**
   * Total number of attempts made so far (including the current one).
   */
  readonly totalAttempts: number;

  /**
   * The delay in milliseconds before the next retry attempt.
   * 0 if the maximum delay was reached or no retry is scheduled.
   */
  readonly nextDelayMs: number;

  /**
   * Total elapsed time in milliseconds since the first attempt.
   */
  readonly totalElapsedMs: number;

  /**
   * The last error that caused a retry (if any).
   */
  readonly lastError?: unknown;

  /**
   * The reason for the current retry state.
   */
  readonly reason: RetryFailureReason;

  /**
   * Whether the retry is still allowed to continue.
   */
  readonly canRetry: boolean;
}

/**
 * Build a RetryContext from the current execution state.
 */
export function createRetryContext(options: {
  requestId: string;
  attempt: number;
  lastError?: unknown;
  totalElapsedMs: number;
  policy: RetryPolicy;
}): RetryContext {
  const {
    requestId,
    attempt,
    lastError,
    totalElapsedMs,
    policy
  } = options;

  const maxAttemptsExceeded = attempt >= policy.maxAttempts;
  const maxElapsedExceeded = totalElapsedMs >= policy.maxElapsedTimeMs;
  const canRetry = !maxAttemptsExceeded && !maxElapsedExceeded;

  let reason: RetryFailureReason;

  if (maxAttemptsExceeded) {
    reason = "MAX_ATTEMPTS_EXCEEDED";
  } else if (maxElapsedExceeded) {
    reason = "MAX_ELAPSED_TIME_EXCEEDED";
  } else {
    reason = "RETRYABLE_ERROR";
  }

  const nextDelayMs = canRetry
    ? policy.initialDelayMs
    : 0;

  return Object.freeze({
    requestId,
    attempt,
    totalAttempts: attempt,
    nextDelayMs,
    totalElapsedMs,
    lastError,
    reason,
    canRetry
  });
}

/**
 * Determine whether an error is considered retryable.
 *
 * By default, all errors are retryable. Non-retryable errors
 * are those explicitly marked by the error-producing layer
 * (e.g., provider returns NON_RETRYABLE, or a validation error).
 */
export function isRetryableError(error: unknown): boolean {
  if (error !== null && typeof error === "object") {
    const err = error as Record<string, unknown>;
    if (err.code === "NON_RETRYABLE") {
      return false;
    }
  }

  return true;
}
