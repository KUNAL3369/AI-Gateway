import type { RetryConfig, BackoffStrategy } from "../domain/config/index.js";

const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_INITIAL_DELAY_MS = 1_000;
const DEFAULT_MAX_DELAY_MS = 30_000;
const DEFAULT_BACKOFF_STRATEGY: BackoffStrategy = "exponential";
const DEFAULT_MAX_ELAPSED_TIME_MS = 120_000;

/**
 * Immutable policy that governs retry behavior.
 *
 * All values are sourced from the Configuration System at construction time.
 * When no retry config is present, sensible defaults are applied.
 */
export class RetryPolicy {
  /**
   * Maximum number of retry attempts (including the initial request).
   */
  public readonly maxAttempts: number;

  /**
   * Initial delay before the first retry in milliseconds.
   */
  public readonly initialDelayMs: number;

  /**
   * Maximum delay between retries in milliseconds.
   */
  public readonly maxDelayMs: number;

  /**
   * Backoff strategy name (fixed, linear, exponential, exponential_jitter).
   */
  public readonly backoffStrategy: BackoffStrategy;

  /**
   * Maximum total elapsed time for all retry attempts in milliseconds.
   */
  public readonly maxElapsedTimeMs: number;

  private constructor(options: {
    maxAttempts: number;
    initialDelayMs: number;
    maxDelayMs: number;
    backoffStrategy: BackoffStrategy;
    maxElapsedTimeMs: number;
  }) {
    this.maxAttempts = options.maxAttempts;
    this.initialDelayMs = options.initialDelayMs;
    this.maxDelayMs = options.maxDelayMs;
    this.backoffStrategy = options.backoffStrategy;
    this.maxElapsedTimeMs = options.maxElapsedTimeMs;
    Object.freeze(this);
  }

  /**
   * Create a policy from the optional retry configuration section.
   * Falls back to defaults for any missing value.
   */
  public static fromConfig(
    config: RetryConfig | undefined
  ): RetryPolicy {
    return new RetryPolicy({
      maxAttempts:
        config?.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
      initialDelayMs:
        config?.initialDelayMs ?? DEFAULT_INITIAL_DELAY_MS,
      maxDelayMs:
        config?.maxDelayMs ?? DEFAULT_MAX_DELAY_MS,
      backoffStrategy:
        config?.backoffStrategy ?? DEFAULT_BACKOFF_STRATEGY,
      maxElapsedTimeMs:
        config?.maxElapsedTimeMs ?? DEFAULT_MAX_ELAPSED_TIME_MS
    });
  }

  /**
   * Create a policy with fully custom values (for testing).
   */
  public static create(options: {
    maxAttempts: number;
    initialDelayMs: number;
    maxDelayMs: number;
    backoffStrategy: BackoffStrategy;
    maxElapsedTimeMs: number;
  }): RetryPolicy {
    return new RetryPolicy(options);
  }
}
