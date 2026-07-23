export type RetryErrorCode =
  | "MAX_ATTEMPTS_EXCEEDED"
  | "MAX_ELAPSED_TIME_EXCEEDED"
  | "CANCELLED"
  | "NON_RETRYABLE";

export interface RetryError {
  readonly code: RetryErrorCode;
  readonly message: string;
  readonly attempts: number;
  readonly lastError?: unknown;
  readonly totalElapsedMs: number;
}

export function maxAttemptsExceeded(
  attempts: number,
  lastError: unknown,
  totalElapsedMs: number
): RetryError {
  return {
    code: "MAX_ATTEMPTS_EXCEEDED",
    message: `Retry exhausted after ${attempts} attempts`,
    attempts,
    lastError,
    totalElapsedMs
  };
}

export function maxElapsedTimeExceeded(
  attempts: number,
  totalElapsedMs: number
): RetryError {
  return {
    code: "MAX_ELAPSED_TIME_EXCEEDED",
    message: `Maximum elapsed time exceeded after ${totalElapsedMs}ms (${attempts} attempts)`,
    attempts,
    totalElapsedMs
  };
}

export function cancelled(
  attempts: number,
  reason: string
): RetryError {
  return {
    code: "CANCELLED",
    message: `Retry cancelled: ${reason}`,
    attempts,
    totalElapsedMs: 0
  };
}

export function nonRetryable(
  error: unknown,
  attempts: number,
  totalElapsedMs: number
): RetryError {
  return {
    code: "NON_RETRYABLE",
    message: "Error is not retryable",
    attempts,
    lastError: error,
    totalElapsedMs
  };
}
