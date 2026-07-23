export type RetryDecision =
  | "RETRY_SAME_ACCOUNT"
  | "RETRY_DIFFERENT_ACCOUNT"
  | "RETRY_DIFFERENT_PROVIDER"
  | "OPEN_CIRCUIT_AND_RETRY"
  | "FAIL_FAST"
  | "RETURN_ERROR";

export interface RetryPolicy {
  readonly maxAttempts: number;
  readonly initialDelayMs: number;
  readonly maxDelayMs: number;
}
