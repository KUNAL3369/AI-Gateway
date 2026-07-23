import type { CircuitBreakerConfig } from "../domain/config/index.js";

/**
 * Default circuit breaker configuration values used when the configuration
 * system does not provide a circuitBreaker section.
 */
const DEFAULT_FAILURE_THRESHOLD = 5;
const DEFAULT_SUCCESS_THRESHOLD = 3;
const DEFAULT_COOLDOWN_DURATION_MS = 30_000;
const DEFAULT_HALF_OPEN_MAX_REQUESTS = 3;
const DEFAULT_ROLLING_WINDOW_MS = 60_000;

/**
 * Immutable policy that governs circuit breaker behavior.
 *
 * All values are sourced from the Configuration System at construction time.
 * When no circuit breaker config is present, sensible defaults are applied.
 */
export class CircuitBreakerPolicy {
  /**
   * Number of consecutive failures required to trip the circuit OPEN.
   */
  public readonly failureThreshold: number;

  /**
   * Number of consecutive successes required in HALF_OPEN to transition
   * back to CLOSED.
   */
  public readonly successThreshold: number;

  /**
   * Duration in milliseconds the circuit stays OPEN before transitioning
   * to HALF_OPEN.
   */
  public readonly cooldownDurationMs: number;

  /**
   * Maximum number of concurrent test requests allowed in HALF_OPEN state.
   */
  public readonly halfOpenMaxRequests: number;

  /**
   * Time window in milliseconds for tracking failures. Failures older than
   * this window may be discarded.
   */
  public readonly rollingWindowMs: number;

  private constructor(options: {
    failureThreshold: number;
    successThreshold: number;
    cooldownDurationMs: number;
    halfOpenMaxRequests: number;
    rollingWindowMs: number;
  }) {
    this.failureThreshold = options.failureThreshold;
    this.successThreshold = options.successThreshold;
    this.cooldownDurationMs = options.cooldownDurationMs;
    this.halfOpenMaxRequests = options.halfOpenMaxRequests;
    this.rollingWindowMs = options.rollingWindowMs;
    Object.freeze(this);
  }

  /**
   * Create a policy from the optional circuit breaker configuration section.
   * Falls back to defaults for any missing value.
   */
  public static fromConfig(
    config: CircuitBreakerConfig | undefined
  ): CircuitBreakerPolicy {
    return new CircuitBreakerPolicy({
      failureThreshold:
        config?.failureThreshold ?? DEFAULT_FAILURE_THRESHOLD,
      successThreshold:
        config?.successThreshold ?? DEFAULT_SUCCESS_THRESHOLD,
      cooldownDurationMs:
        config?.cooldownDurationMs ?? DEFAULT_COOLDOWN_DURATION_MS,
      halfOpenMaxRequests:
        config?.halfOpenMaxRequests ?? DEFAULT_HALF_OPEN_MAX_REQUESTS,
      rollingWindowMs:
        config?.rollingWindowMs ?? DEFAULT_ROLLING_WINDOW_MS
    });
  }

  /**
   * Create a policy with fully custom values (for testing).
   */
  public static create(options: {
    failureThreshold: number;
    successThreshold: number;
    cooldownDurationMs: number;
    halfOpenMaxRequests: number;
    rollingWindowMs: number;
  }): CircuitBreakerPolicy {
    return new CircuitBreakerPolicy(options);
  }
}
