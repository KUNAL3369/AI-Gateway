import { randomUUID } from "node:crypto";

import type { Result } from "@aigateway/shared";
import type { GatewayEventMap } from "../domain/events/index.js";
import type { EventBus } from "../application/ports/event-bus.js";
import type { CircuitBreaker } from "../circuit-breaker/circuit-breaker.js";

import type { RetryPolicy } from "./policy.js";
import type { BackoffCalculator } from "./backoff.js";
import type { Clock } from "./clock.js";
import type { RetryError } from "./errors.js";

import { isRetryableError } from "./context.js";
import { getBackoffCalculator } from "./backoff.js";
import {
  maxAttemptsExceeded,
  maxElapsedTimeExceeded,
  cancelled,
  nonRetryable
} from "./errors.js";

export interface RetryEngineOptions {
  readonly policy: RetryPolicy;
  readonly clock: Clock;
  readonly eventBus: EventBus<GatewayEventMap>;
  readonly backoffCalculator?: BackoffCalculator;
  readonly circuitBreaker?: CircuitBreaker;
}

export interface ExecuteOptions {
  readonly abortSignal?: AbortSignal;
  readonly isRetryable?: (error: unknown) => boolean;
  readonly accountId?: string;
}

/**
 * Retry Engine — manages retry logic for provider API calls.
 *
 * Responsibilities:
 * - Execute operations with automatic retries on failure
 * - Calculate backoff delays using configurable strategies
 * - Respect max attempts and max elapsed time limits
 * - Support external cancellation via AbortSignal
 * - Publish typed lifecycle events (RetryScheduled, RetryStarted,
 *   RetrySucceeded, RetryFailed, RetryExhausted, RetryCancelled)
 * - Integrate with CircuitBreaker for health-aware retrying
 *
 * The retry engine NEVER:
 * - calls providers directly
 * - schedules requests
 * - knows about HTTP, Fastify, CLI, or response generation
 */
export class RetryEngine {
  private readonly policy: RetryPolicy;
  private readonly clock: Clock;
  private readonly eventBus: EventBus<GatewayEventMap>;
  private readonly backoffCalculator: BackoffCalculator;
  private readonly circuitBreaker: CircuitBreaker | undefined;

  public constructor(options: RetryEngineOptions) {
    this.policy = options.policy;
    this.clock = options.clock;
    this.eventBus = options.eventBus;
    this.backoffCalculator =
      options.backoffCalculator ?? getBackoffCalculator(this.policy.backoffStrategy);
    this.circuitBreaker = options.circuitBreaker;
  }

  /**
   * Execute an operation with retry support.
   *
   * The first invocation is the initial attempt (not a retry). On failure the
   * engine evaluates whether a retry should be made and, if so, waits for the
   * calculated backoff delay before re-invoking the operation.
   *
   * @param requestId - Unique identifier for the request
   * @param operation - Async function to execute and potentially retry
   * @param options - Optional configuration (abort signal, retryability check,
   *   account id for circuit breaker integration)
   * @returns A Result containing either the operation's value or a RetryError
   */
  public async execute<T>(
    requestId: string,
    operation: () => Promise<T>,
    options: ExecuteOptions = {}
  ): Promise<Result<T, RetryError>> {
    const { abortSignal, isRetryable, accountId } = options;
    const shouldRetry = isRetryable ?? isRetryableError;
    const startTime = this.clock.now();

    // Check abort signal before starting
    if (abortSignal?.aborted === true) {
      const reason = this.extractAbortReason(abortSignal);
      await this.publish("RetryCancelled", { requestId, attempts: 0, reason });
      return { ok: false, error: cancelled(0, reason) };
    }

    let lastError: unknown;
    let attempt = 0;
    let lastDelayMs = 0;

    while (attempt < this.policy.maxAttempts) {
      attempt++;
      const totalElapsedMs = this.clock.now() - startTime;
      const isInitialAttempt = attempt === 1;

      // --- Check circuit breaker before this attempt ---
      if (this.circuitBreaker !== undefined && accountId !== undefined) {
        const allowed = await this.circuitBreaker.shouldAllowRequest(accountId);
        if (!allowed) {
          const reason = `Circuit open for account ${accountId}`;
          await this.publish("RetryCancelled", { requestId, attempts: attempt, reason });
          return { ok: false, error: cancelled(attempt, reason) };
        }
      }

      // --- Execute the operation ---
      try {
        const value = await operation();

        // Operation succeeded
        if (!isInitialAttempt) {
          await this.publish("RetrySucceeded", {
            requestId,
            attempt,
            totalAttempts: attempt
          });
        }

        return { ok: true, value };
      } catch (error: unknown) {
        lastError = error;
      }

      // --- Operation failed — check conditions ---

      // 1. Check if error is retryable
      if (!shouldRetry(lastError)) {
        if (!isInitialAttempt) {
          await this.publish("RetryFailed", {
            requestId,
            attempt,
            error: lastError,
            willRetry: false,
            delayMs: lastDelayMs
          });
        }
        return { ok: false, error: nonRetryable(lastError, attempt, totalElapsedMs) };
      }

      // 2. Check max elapsed time (only relevant after at least one retry)
      if (totalElapsedMs >= this.policy.maxElapsedTimeMs) {
        if (!isInitialAttempt) {
          await this.publish("RetryFailed", {
            requestId,
            attempt,
            error: lastError,
            willRetry: false,
            delayMs: lastDelayMs
          });
        }
        await this.publish("RetryExhausted", {
          requestId,
          attempts: attempt,
          lastError,
          totalElapsedMs
        });
        return { ok: false, error: maxElapsedTimeExceeded(attempt, totalElapsedMs) };
      }

      // 3. Check if we've exhausted max attempts
      if (attempt >= this.policy.maxAttempts) {
        if (!isInitialAttempt) {
          await this.publish("RetryFailed", {
            requestId,
            attempt,
            error: lastError,
            willRetry: false,
            delayMs: lastDelayMs
          });
        }
        await this.publish("RetryExhausted", {
          requestId,
          attempts: attempt,
          lastError,
          totalElapsedMs
        });
        return { ok: false, error: maxAttemptsExceeded(attempt, lastError, totalElapsedMs) };
      }

      // --- We will retry — prepare the next attempt ---

      // Record failure on circuit breaker
      if (this.circuitBreaker !== undefined && accountId !== undefined) {
        await this.circuitBreaker.recordFailure(accountId);
      }

      // Calculate backoff delay
      lastDelayMs = this.backoffCalculator.calculate(
        attempt,
        this.policy.initialDelayMs,
        this.policy.maxDelayMs
      );

      // For retries, publish RetryFailed indicating we'll retry
      if (!isInitialAttempt) {
        await this.publish("RetryFailed", {
          requestId,
          attempt,
          error: lastError,
          willRetry: true,
          delayMs: lastDelayMs
        });
      }

      // Schedule the retry
      await this.publish("RetryScheduled", {
        requestId,
        attempt: attempt + 1,
        delayMs: lastDelayMs,
        reason: String(lastError ?? "Unknown error")
      });

      // Wait for backoff
      await this.clock.delay(lastDelayMs);

      // Check abort signal after delay
      if (abortSignal !== undefined && abortSignal.aborted) {
        const reason = this.extractAbortReason(abortSignal);
        await this.publish("RetryCancelled", { requestId, attempts: attempt, reason });
        return { ok: false, error: cancelled(attempt, reason) };
      }

      // Announce the next retry is starting
      await this.publish("RetryStarted", {
        requestId,
        attempt: attempt + 1,
        delayMs: lastDelayMs,
        strategy: this.policy.backoffStrategy
      });
    }

    // Should not reach here, but ensure exhaustive return
    const totalElapsedMs = this.clock.now() - startTime;
    const error = maxAttemptsExceeded(attempt, lastError, totalElapsedMs);
    await this.publish("RetryExhausted", {
      requestId,
      attempts: attempt,
      lastError,
      totalElapsedMs
    });
    return { ok: false, error };
  }

  // ---------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------

  private extractAbortReason(signal: AbortSignal): string {
    if (signal.reason !== undefined && signal.reason !== null) {
      return String(signal.reason);
    }

    return "Aborted";
  }

  private async publish<TName extends keyof GatewayEventMap & string>(
    name: TName,
    payload: GatewayEventMap[TName]["payload"]
  ): Promise<void> {
    await this.eventBus.publish({
      id: randomUUID(),
      name,
      occurredAt: new Date(),
      payload
    } as GatewayEventMap[TName]);
  }
}
