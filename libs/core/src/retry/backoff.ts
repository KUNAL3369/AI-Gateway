/**
 * Pluggable backoff calculation strategy.
 */
export interface BackoffCalculator {
  readonly name: string;

  /**
   * Calculate the delay in milliseconds for the given attempt number.
   *
   * @param attempt - The current attempt number (1-based)
   * @param initialDelayMs - The base delay
   * @param maxDelayMs - The maximum allowed delay
   */
  calculate(attempt: number, initialDelayMs: number, maxDelayMs: number): number;
}

/**
 * Fixed backoff: always returns initialDelayMs (capped at maxDelayMs).
 */
export class FixedBackoff implements BackoffCalculator {
  public readonly name = "fixed";

  public calculate(
    _attempt: number,
    initialDelayMs: number,
    maxDelayMs: number
  ): number {
    return Math.min(initialDelayMs, maxDelayMs);
  }
}

/**
 * Linear backoff: delay = initialDelay * attempt (capped at maxDelayMs).
 */
export class LinearBackoff implements BackoffCalculator {
  public readonly name = "linear";

  public calculate(
    attempt: number,
    initialDelayMs: number,
    maxDelayMs: number
  ): number {
    return Math.min(initialDelayMs * attempt, maxDelayMs);
  }
}

/**
 * Exponential backoff: delay = initialDelay * 2^(attempt-1) (capped at maxDelayMs).
 */
export class ExponentialBackoff implements BackoffCalculator {
  public readonly name = "exponential";

  public calculate(
    attempt: number,
    initialDelayMs: number,
    maxDelayMs: number
  ): number {
    const delay = initialDelayMs * Math.pow(2, attempt - 1);
    return Math.min(delay, maxDelayMs);
  }
}

/**
 * Exponential backoff with full jitter.
 *
 * delay = random_between(0, min(initialDelay * 2^(attempt-1), maxDelay))
 *
 * This prevents thundering herd problems when multiple clients
 * retry simultaneously.
 */
export class ExponentialJitterBackoff implements BackoffCalculator {
  public readonly name = "exponential_jitter";

  public calculate(
    attempt: number,
    initialDelayMs: number,
    maxDelayMs: number
  ): number {
    const baseDelay = initialDelayMs * Math.pow(2, attempt - 1);
    const capped = Math.min(baseDelay, maxDelayMs);
    return Math.floor(Math.random() * (capped + 1));
  }
}

/**
 * Backoff calculator registry: resolves a strategy name to an instance.
 */
const DEFAULT_CALCULATORS: Record<string, BackoffCalculator> = {
  fixed: new FixedBackoff(),
  linear: new LinearBackoff(),
  exponential: new ExponentialBackoff(),
  exponential_jitter: new ExponentialJitterBackoff()
};

export function getBackoffCalculator(
  name: string
): BackoffCalculator {
  const calculator = DEFAULT_CALCULATORS[name];

  if (calculator === undefined) {
    // Fall back to exponential for unknown strategies
    return DEFAULT_CALCULATORS.exponential!;
  }

  return calculator;
}
