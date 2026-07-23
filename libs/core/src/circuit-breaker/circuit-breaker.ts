import { randomUUID } from "node:crypto";

import type { AccountManager } from "../account-manager/account-manager.js";
import type { GatewayEventMap } from "../domain/events/index.js";
import type { EventBus } from "../application/ports/event-bus.js";

import { CircuitBreakerPolicy } from "./policy.js";
import type {
  AccountCircuitState,
  CircuitBreakerMetricsSnapshot
} from "./state.js";
import { createInitialState, createSnapshot } from "./state.js";

export interface CircuitBreakerOptions {
  readonly accountManager: AccountManager;
  readonly eventBus: EventBus<GatewayEventMap>;
  readonly policy?: CircuitBreakerPolicy;
}

/**
 * Circuit Breaker — protects unhealthy accounts from receiving traffic.
 *
 * Responsibilities:
 * - Track per-account circuit state (CLOSED / OPEN / HALF_OPEN)
 * - Record successes and failures per account
 * - Decide whether a request should be allowed for an account
 * - Update account status through AccountManager on state transitions
 * - Publish typed lifecycle events (CircuitOpened, CircuitHalfOpened,
 *   CircuitClosed, CircuitFailureRecorded, CircuitSuccessRecorded)
 *
 * The circuit breaker NEVER:
 * - performs retries
 * - calls providers
 * - schedules requests
 * - knows about HTTP, Fastify, CLI, or response generation
 */
export class CircuitBreaker {
  private readonly accountManager: AccountManager;
  private readonly eventBus: EventBus<GatewayEventMap>;
  private readonly policy: CircuitBreakerPolicy;
  private readonly accounts: Map<string, AccountCircuitState>;

  public constructor(options: CircuitBreakerOptions) {
    this.accountManager = options.accountManager;
    this.eventBus = options.eventBus;
    this.policy = options.policy ?? CircuitBreakerPolicy.fromConfig(undefined);
    this.accounts = new Map();
  }

  // ---------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------

  /**
   * Record a successful API call for the given account.
   *
   * In HALF_OPEN state, reaching the success threshold transitions
   * the circuit back to CLOSED and sets the account status to ACTIVE.
   */
  public async recordSuccess(accountId: string): Promise<void> {
    const entry = this.accounts.get(accountId);

    if (entry === undefined) {
      return;
    }

    entry.successCount += 1;
    entry.consecutiveSuccesses += 1;
    entry.consecutiveFailures = 0;
    entry.lastSuccessAt = Date.now();

    // Decrement half-open request counter when a response arrives
    if (entry.halfOpenRequests > 0) {
      entry.halfOpenRequests -= 1;
    }

    await this.publish("CircuitSuccessRecorded", {
      accountId,
      successCount: entry.successCount,
      consecutiveSuccesses: entry.consecutiveSuccesses
    });

    // In HALF_OPEN, reaching successThreshold heals the circuit
    if (
      entry.state === "HALF_OPEN" &&
      entry.consecutiveSuccesses >= this.policy.successThreshold
    ) {
      entry.state = "CLOSED";
      entry.consecutiveFailures = 0;
      entry.openedAt = undefined;

      await this.accountManager.setStatus(accountId, "ACTIVE");

      await this.publish("CircuitClosed", {
        accountId,
        reason: `Healed after ${entry.consecutiveSuccesses} consecutive successes (threshold: ${this.policy.successThreshold})`
      });
    }
  }

  /**
   * Record a failed API call for the given account.
   *
   * In CLOSED state, reaching the failure threshold trips the circuit
   * to OPEN. In HALF_OPEN state, any failure re-opens the circuit.
   */
  public async recordFailure(accountId: string): Promise<void> {
    const entry = this.accounts.get(accountId);

    if (entry === undefined) {
      return;
    }

    entry.failureCount += 1;
    entry.consecutiveFailures += 1;
    entry.consecutiveSuccesses = 0;
    entry.lastFailureAt = Date.now();

    // Decrement half-open request counter when a response arrives
    if (entry.halfOpenRequests > 0) {
      entry.halfOpenRequests -= 1;
    }

    await this.publish("CircuitFailureRecorded", {
      accountId,
      failureCount: entry.failureCount,
      consecutiveFailures: entry.consecutiveFailures
    });

    // --- State transitions triggered by failures ---

    if (entry.state === "HALF_OPEN") {
      // A failure in HALF_OPEN re-opens the circuit
      entry.state = "OPEN";
      entry.openedAt = Date.now();
      entry.consecutiveSuccesses = 0;

      await this.accountManager.setStatus(accountId, "CIRCUIT_OPEN");

      await this.publish("CircuitOpened", {
        accountId,
        reason: `Failure in HALF_OPEN state (consecutive failures: ${entry.consecutiveFailures})`
      });

      return;
    }

    if (
      entry.state === "CLOSED" &&
      entry.consecutiveFailures >= this.policy.failureThreshold
    ) {
      // Consecutive failures in CLOSED trip the circuit
      entry.state = "OPEN";
      entry.openedAt = Date.now();

      await this.accountManager.setStatus(accountId, "CIRCUIT_OPEN");

      await this.publish("CircuitOpened", {
        accountId,
        reason: `Failure threshold reached (${entry.consecutiveFailures} consecutive failures, threshold: ${this.policy.failureThreshold})`
      });
    }
  }

  /**
   * Check whether a request should be allowed for the given account.
   *
   * - CLOSED: always allowed
   * - OPEN: blocked unless the cooldown has expired (→ HALF_OPEN)
   * - HALF_OPEN: allowed if under the half-open max requests limit
   */
  public async shouldAllowRequest(accountId: string): Promise<boolean> {
    const entry = this.getOrCreate(accountId);

    if (entry.state === "CLOSED") {
      return true;
    }

    if (entry.state === "OPEN") {
      const now = Date.now();
      const elapsed = now - (entry.openedAt ?? now);

      if (elapsed >= this.policy.cooldownDurationMs) {
        // Cooldown expired — transition to HALF_OPEN
        entry.state = "HALF_OPEN";
        entry.consecutiveSuccesses = 0;
        entry.halfOpenRequests = 1;

        await this.accountManager.setStatus(accountId, "HALF_OPEN");

        await this.publish("CircuitHalfOpened", {
          accountId,
          reason: `Cooldown expired after ${this.policy.cooldownDurationMs}ms`
        });

        return true;
      }

      return false;
    }

    // HALF_OPEN — allow if under the max requests limit
    if (entry.halfOpenRequests < this.policy.halfOpenMaxRequests) {
      entry.halfOpenRequests += 1;
      return true;
    }

    return false;
  }

  /**
   * Get an immutable snapshot of the current circuit breaker metrics
   * for the given account.
   */
  public getState(accountId: string): CircuitBreakerMetricsSnapshot | undefined {
    const entry = this.accounts.get(accountId);

    if (entry === undefined) {
      return undefined;
    }

    return createSnapshot(entry);
  }

  /**
   * Reset the circuit breaker for an account back to CLOSED state.
   * If no state exists, initializes it.
   */
  public reset(accountId: string): void {
    this.accounts.set(accountId, createInitialState(accountId));
  }

  // ---------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------

  /**
   * Get or create the internal state for an account.
   */
  private getOrCreate(accountId: string): AccountCircuitState {
    let entry = this.accounts.get(accountId);

    if (entry === undefined) {
      entry = createInitialState(accountId);
      this.accounts.set(accountId, entry);
    }

    return entry;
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
