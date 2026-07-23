export type CircuitBreakerErrorCode =
  | "ACCOUNT_NOT_FOUND"
  | "INVALID_TRANSITION"
  | "NOT_INITIALIZED";

export interface CircuitBreakerError {
  readonly code: CircuitBreakerErrorCode;
  readonly message: string;
}

export function accountNotFound(accountId: string): CircuitBreakerError {
  return {
    code: "ACCOUNT_NOT_FOUND",
    message: `Circuit breaker has no state for account "${accountId}". Call reset() first.`
  };
}

export function invalidTransition(
  from: string,
  to: string
): CircuitBreakerError {
  return {
    code: "INVALID_TRANSITION",
    message: `Cannot transition from "${from}" to "${to}"`
  };
}
