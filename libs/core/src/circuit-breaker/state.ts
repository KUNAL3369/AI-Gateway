import type { CircuitState } from "../domain/circuit-breaker/index.js";

export type { CircuitState };

/**
 * Per-account circuit breaker state machine state.
 *
 * Mirrors the `CircuitState` type from the domain layer but is kept
 * as a re-export here so the circuit-breaker module is self-contained.
 */

/**
 * Immutable snapshot of a single account's circuit breaker metrics.
 */
export interface CircuitBreakerMetricsSnapshot {
  readonly accountId: string;
  readonly state: CircuitState;
  readonly failureCount: number;
  readonly successCount: number;
  readonly consecutiveFailures: number;
  readonly consecutiveSuccesses: number;
  readonly openedAt: number | undefined;
  readonly lastFailureAt: number | undefined;
  readonly lastSuccessAt: number | undefined;
  readonly halfOpenRequests: number;
}

/**
 * Internal mutable state for a single account tracked by the circuit breaker.
 * Not exported — consumers interact through immutable snapshots only.
 */
export interface AccountCircuitState {
  readonly accountId: string;
  state: CircuitState;
  failureCount: number;
  successCount: number;
  consecutiveFailures: number;
  consecutiveSuccesses: number;
  openedAt: number | undefined;
  lastFailureAt: number | undefined;
  lastSuccessAt: number | undefined;
  halfOpenRequests: number;
}

/**
 * Build an immutable snapshot from internal mutable state.
 */
export function createSnapshot(state: AccountCircuitState): CircuitBreakerMetricsSnapshot {
  return Object.freeze({
    accountId: state.accountId,
    state: state.state,
    failureCount: state.failureCount,
    successCount: state.successCount,
    consecutiveFailures: state.consecutiveFailures,
    consecutiveSuccesses: state.consecutiveSuccesses,
    openedAt: state.openedAt,
    lastFailureAt: state.lastFailureAt,
    lastSuccessAt: state.lastSuccessAt,
    halfOpenRequests: state.halfOpenRequests
  });
}

/**
 * Create a fresh internal state for an account (defaults to CLOSED).
 */
export function createInitialState(accountId: string): AccountCircuitState {
  return {
    accountId,
    state: "CLOSED",
    failureCount: 0,
    successCount: 0,
    consecutiveFailures: 0,
    consecutiveSuccesses: 0,
    openedAt: undefined,
    lastFailureAt: undefined,
    lastSuccessAt: undefined,
    halfOpenRequests: 0
  };
}
