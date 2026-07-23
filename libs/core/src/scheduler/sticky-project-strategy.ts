import type { AccountReadModel } from "../account-manager/read-models.js";
import type { AccountStatus } from "../domain/account/index.js";
import type { SchedulingStrategy } from "./strategy.js";
import type { SelectionResult } from "./types.js";
import { PriorityStrategy } from "./priority-strategy.js";

/**
 * Statuses that render an account ineligible for selection.
 */
const FAILED_STATUSES: ReadonlySet<AccountStatus> = new Set([
  "CIRCUIT_OPEN",
  "INVALID_CREDENTIALS",
  "QUOTA_EXHAUSTED"
]);

/**
 * Options for constructing a StickyProjectStrategy.
 */
export interface StickyProjectStrategyOptions {
  /**
   * Callback that returns the current workspace key.
   * The strategy uses this to determine which workspace the
   * current request belongs to, enabling per-workspace affinity.
   *
   * When omitted, a default key `"_default"` is used, meaning
   * all requests share the same sticky assignment (single-project
   * mode).
   */
  readonly getWorkspace?: () => string | undefined;

  /**
   * Time-to-live for sticky assignments in milliseconds.
   * After this period, a workspace's pinned account may be
   * reassigned if it is no longer eligible.
   * @default 300_000 (5 minutes)
   */
  readonly ttlMs?: number;

  /**
   * Fallback strategy used when:
   * - No sticky assignment exists for the current workspace
   * - The pinned account is no longer eligible
   * - The assignment has expired
   *
   * @default PriorityStrategy
   */
  readonly fallback?: SchedulingStrategy;
}

interface StickyAssignment {
  readonly accountId: string;
  readonly assignedAt: number;
}

/**
 * Sticky-project scheduling strategy.
 *
 * Pins a project/workspace to the same account for consistency.
 * Once an account is selected for a workspace, subsequent requests
 * from the same workspace are routed to the same account as long
 * as it remains eligible.
 *
 * Selection rules:
 * 1. If the current workspace has an active sticky assignment and
 *    the pinned account is among the eligible candidates, return it
 * 2. If the pinned account is no longer eligible or the assignment
 *    has expired, delegate to the fallback strategy
 * 3. Store the fallback's selection as the new sticky assignment
 * 4. If no workspace is available, delegate directly to fallback
 *    (no affinity is applied)
 *
 * Expiration (`ttlMs`) prevents permanently pinning to an account
 * that has rotated out or has degraded. When the TTL expires, the
 * next request re-evaluates and may reassign to a better account.
 */
export class StickyProjectStrategy implements SchedulingStrategy {
  public readonly name = "sticky-project";

  private readonly getWorkspace: () => string | undefined;
  private readonly ttlMs: number;
  private readonly fallback: SchedulingStrategy;
  private readonly assignments: Map<string, StickyAssignment>;

  public constructor(options?: StickyProjectStrategyOptions) {
    this.getWorkspace = options?.getWorkspace ?? (() => "_default");
    this.ttlMs = options?.ttlMs ?? 300_000;
    this.fallback = options?.fallback ?? new PriorityStrategy();
    this.assignments = new Map();
  }

  public select(
    candidates: readonly AccountReadModel[],
    requiredCapabilities?: readonly string[]
  ): SelectionResult {
    const eligible = candidates.filter((account) => this.isEligible(account));

    if (eligible.length === 0) {
      return {
        account: "",
        strategy: this.name,
        score: 0,
        reason: "No eligible account found",
        metadata: {}
      };
    }

    const workspace = this.getWorkspace();

    // Without a workspace key, delegate to fallback (no pinning)
    if (workspace === undefined) {
      const result = this.fallback.select(eligible, requiredCapabilities);
      return {
        ...result,
        strategy: this.name,
        metadata: {
          ...result.metadata,
          stickyWorkspace: undefined,
          stickyExpired: false,
          fallbackUsed: true
        }
      };
    }

    const assignment = this.assignments.get(workspace);

    // Check if we have an active, unexpired assignment
    if (assignment !== undefined) {
      const expired = Date.now() - assignment.assignedAt >= this.ttlMs;

      if (!expired) {
        const pinned = eligible.find((a) => a.id === assignment.accountId);

        if (pinned !== undefined) {
          return {
            account: pinned.id,
            strategy: this.name,
            score: Math.max(1, 100 - pinned.priority),
            reason: `Sticky assignment for workspace "${workspace}" (account=${pinned.id})`,
            metadata: {
              stickyWorkspace: workspace,
              stickyAccount: pinned.id,
              stickyExpired: false,
              assignedAt: assignment.assignedAt,
              eligibleCount: eligible.length,
              filteredCount: candidates.length - eligible.length
            }
          };
        }
      }
    }

    // No valid assignment — delegate to fallback and store the result
    const result = this.fallback.select(eligible, requiredCapabilities);

    if (result.account !== "") {
      this.assignments.set(workspace, {
        accountId: result.account,
        assignedAt: Date.now()
      });
    }

    return {
      ...result,
      strategy: this.name,
      metadata: {
        ...result.metadata,
        stickyWorkspace: workspace,
        stickyExpired: assignment !== undefined,
        fallbackUsed: true,
        newlyAssigned: result.account !== ""
      }
    };
  }

  /**
   * Clear all sticky assignments.
   * Useful for testing or configuration reloads.
   */
  public clearAssignments(): void {
    this.assignments.clear();
  }

  /**
   * Get the sticky assignment for a workspace, if any.
   */
  public getAssignment(workspace: string): StickyAssignment | undefined {
    return this.assignments.get(workspace);
  }

  /**
   * Manually set a sticky assignment for a workspace.
   * Useful for pre-seeding assignments before the first request.
   */
  public setAssignment(workspace: string, accountId: string): void {
    this.assignments.set(workspace, {
      accountId,
      assignedAt: Date.now()
    });
  }

  private isEligible(account: AccountReadModel): boolean {
    // 1. Disabled accounts
    if (!account.enabled) {
      return false;
    }

    // 2. Failed accounts
    if (FAILED_STATUSES.has(account.status)) {
      return false;
    }

    // 3. Cooling accounts
    if (account.status === "COOLDOWN") {
      return false;
    }
    if (
      account.cooldownUntil !== undefined &&
      new Date(account.cooldownUntil) > new Date()
    ) {
      return false;
    }

    return true;
  }
}
