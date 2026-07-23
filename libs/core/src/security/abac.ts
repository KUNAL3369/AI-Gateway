/**
 * ABAC Engine — Attribute-Based Access Control as RBAC extension.
 * Evaluates contextual conditions (time, IP, resource ownership, custom attributes)
 * to provide fine-grained authorization decisions.
 */

import { randomUUID } from "node:crypto";
import type { EventBus } from "../application/ports/event-bus.js";
import type {
  AuthIdentity,
  AbacCondition,
  AbacPolicy,
  SecurityConfig
} from "./types.js";
import type { SecurityEventMap } from "./events.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface AbacContext {
  readonly identity: AuthIdentity;
  readonly resource: string;
  readonly action: string;
  readonly timestamp: Date;
  readonly clientIp?: string;
  readonly resourceAttributes?: Readonly<Record<string, string | number | boolean>>;
}

export interface AuthorizationResult {
  readonly authorized: boolean;
  readonly reason?: string;
  readonly policyId?: string;
  readonly matchedConditions?: readonly string[];
}

// ---------------------------------------------------------------------------
// ABAC Engine
// ---------------------------------------------------------------------------

export class AbacEngine {
  private policies: AbacPolicy[];
  private readonly eventBus: EventBus<SecurityEventMap> | undefined;

  public constructor(
    policies?: readonly AbacPolicy[],
    eventBus?: EventBus<SecurityEventMap>
  ) {
    this.policies = [...(policies ?? [])];
    this.eventBus = eventBus;
  }

  public addPolicy(policy: AbacPolicy): void {
    this.policies = [...this.policies, policy];
  }

  public removePolicy(policyId: string): void {
    this.policies = this.policies.filter(
      (p) => p.id !== policyId
    );
  }

  public getPolicies(): readonly AbacPolicy[] {
    return [...this.policies];
  }

  /**
   * Evaluate all applicable policies against the given context.
   * Returns the first matching policy's decision (allow/deny).
   * If no policies match, returns authorized: true (default allow).
   */
  public async evaluate(context: AbacContext): Promise<AuthorizationResult> {
    // Sort policies by priority (descending - higher priority first)
    const sortedPolicies = [...this.policies].sort(
      (a, b) => b.priority - a.priority
    );

    // Evaluate each policy in priority order
    for (const policy of sortedPolicies) {
      const matches = await this.evaluatePolicy(policy, context);

      if (matches) {
        const result: AuthorizationResult = {
          authorized: policy.effect === "allow",
          reason: `${policy.effect} by policy "${policy.name}" (${policy.id})`,
          policyId: policy.id,
          matchedConditions: this.getMatchedConditionNames(policy)
        };

        await this.publishEvaluation(context, policy, result);
        return result;
      }
    }

    // Default: allow if no policies match
    return {
      authorized: true,
      reason: "No ABAC policies matched — default allow"
    };
  }

  // -----------------------------------------------------------------------
  // Policy evaluation
  // -----------------------------------------------------------------------

  private async evaluatePolicy(
    policy: AbacPolicy,
    context: AbacContext
  ): Promise<boolean> {
    // All conditions must match for the policy to apply (AND logic)
    for (const condition of policy.conditions) {
      if (!this.evaluateCondition(condition, context)) {
        return false;
      }
    }
    return true;
  }

  private evaluateCondition(
    condition: AbacCondition,
    context: AbacContext
  ): boolean {
    switch (condition.type) {
      case "time_of_day":
        return this.evaluateTimeOfDay(condition, context.timestamp);
      case "day_of_week":
        return this.evaluateDayOfWeek(condition, context.timestamp);
      case "ip_range":
        return this.evaluateIpRange(condition, context.clientIp);
      case "resource_owner":
        return this.evaluateResourceOwner(condition, context);
      case "attribute":
        return this.evaluateAttribute(condition, context);
      default:
        return false;
    }
  }

  // -----------------------------------------------------------------------
  // Condition evaluators
  // -----------------------------------------------------------------------

  private evaluateTimeOfDay(
    condition: AbacCondition,
    timestamp: Date
  ): boolean {
    if (condition.startTime === undefined || condition.endTime === undefined) {
      return false;
    }

    const currentMinutes = timestamp.getHours() * 60 + timestamp.getMinutes();
    const [startH, startM] = condition.startTime.split(":").map(Number);
    const [endH, endM] = condition.endTime.split(":").map(Number);

    if (startH === undefined || startM === undefined || endH === undefined || endM === undefined) {
      return false;
    }

    const startMinutes = startH * 60 + startM;
    const endMinutes = endH * 60 + endM;

    // Handle overnight ranges (e.g., 22:00 to 06:00)
    if (startMinutes > endMinutes) {
      return currentMinutes >= startMinutes || currentMinutes <= endMinutes;
    }

    return currentMinutes >= startMinutes && currentMinutes <= endMinutes;
  }

  private evaluateDayOfWeek(
    condition: AbacCondition,
    timestamp: Date
  ): boolean {
    if (condition.days === undefined || condition.days.length === 0) {
      return false;
    }

    const dayNames = [
      "sunday", "monday", "tuesday", "wednesday",
      "thursday", "friday", "saturday"
    ];
    const currentDay = dayNames[timestamp.getDay()];

    return condition.days.some(
      (day) => day.toLowerCase() === currentDay
    );
  }

  private evaluateIpRange(
    condition: AbacCondition,
    clientIp: string | undefined
  ): boolean {
    if (condition.ranges === undefined || condition.ranges.length === 0) {
      return false;
    }

    if (clientIp === undefined) {
      return false;
    }

    return condition.ranges.some((range) => this.isIpInRange(clientIp, range));
  }

  private evaluateResourceOwner(
    condition: AbacCondition,
    context: AbacContext
  ): boolean {
    if (condition.ownerAttribute === undefined) {
      return false;
    }

    const resourceAttrs = context.resourceAttributes;
    if (resourceAttrs === undefined) {
      return false;
    }

    const ownerValue = resourceAttrs[condition.ownerAttribute];
    if (ownerValue === undefined) {
      return false;
    }

    // Check if the identity ID matches the resource owner
    return String(ownerValue) === context.identity.id;
  }

  private evaluateAttribute(
    condition: AbacCondition,
    context: AbacContext
  ): boolean {
    if (condition.attribute === undefined || condition.operator === undefined) {
      return false;
    }

    // Get attribute value from identity metadata or resource attributes
    const identityValue = context.identity.metadata[condition.attribute];
    const resourceValue = context.resourceAttributes?.[condition.attribute];
    const value = resourceValue ?? identityValue;

    if (value === undefined) {
      return false;
    }

    if (condition.value === undefined) {
      return false;
    }

    return this.compareValues(value, condition.operator, condition.value);
  }

  // -----------------------------------------------------------------------
  // Comparison helpers
  // -----------------------------------------------------------------------

  private compareValues(
    actual: string | number | boolean,
    operator: string,
    expected: string | number | boolean | readonly (string | number | boolean)[]
  ): boolean {
    switch (operator) {
      case "eq":
        return actual === expected;
      case "neq":
        return actual !== expected;
      case "gt":
        return Number(actual) > Number(expected);
      case "lt":
        return Number(actual) < Number(expected);
      case "gte":
        return Number(actual) >= Number(expected);
      case "lte":
        return Number(actual) <= Number(expected);
      case "in":
        return Array.isArray(expected) && expected.includes(actual);
      case "not_in":
        return Array.isArray(expected) && !expected.includes(actual);
      case "contains":
        return String(actual).includes(String(expected));
      default:
        return false;
    }
  }

  // -----------------------------------------------------------------------
  // IP range matching (CIDR-like)
  // -----------------------------------------------------------------------

  private isIpInRange(ip: string, range: string): boolean {
    // Handle CIDR notation (e.g., "192.168.1.0/24")
    if (range.includes("/")) {
      const [rangeIp, prefixStr] = range.split("/");
      if (rangeIp === undefined || prefixStr === undefined) return false;

      const prefix = Number(prefixStr);
      if (isNaN(prefix)) return false;

      return this.isIpInCidr(ip, rangeIp, prefix);
    }

    // Handle wildcards (e.g., "192.168.1.*")
    if (range.includes("*")) {
      return this.isIpWildcardMatch(ip, range);
    }

    // Exact match
    return ip === range;
  }

  private isIpInCidr(ip: string, cidrIp: string, prefix: number): boolean {
    const ipParts = ip.split(".").map(Number);
    const cidrParts = cidrIp.split(".").map(Number);

    if (ipParts.length !== 4 || cidrParts.length !== 4) {
      return false;
    }

    // Validate all parts are numbers
    if (ipParts.some(isNaN) || cidrParts.some(isNaN)) {
      return false;
    }

    const ipNum = this.ipToNumber(ipParts);
    const cidrNum = this.ipToNumber(cidrParts);

    const mask = (~0 << (32 - prefix)) >>> 0;
    return (ipNum & mask) === (cidrNum & mask);
  }

  private ipToNumber(parts: readonly number[]): number {
    return (
      ((parts[0] ?? 0) << 24) |
      ((parts[1] ?? 0) << 16) |
      ((parts[2] ?? 0) << 8) |
      ((parts[3] ?? 0) >>> 0)
    ) >>> 0;
  }

  private isIpWildcardMatch(ip: string, pattern: string): boolean {
    const ipParts = ip.split(".");
    const patternParts = pattern.split(".");

    if (ipParts.length !== 4 || patternParts.length !== 4) {
      return false;
    }

    return patternParts.every(
      (part, index) => part === "*" || part === ipParts[index]
    );
  }

  // -----------------------------------------------------------------------
  // Helpers
  // -----------------------------------------------------------------------

  private getMatchedConditionNames(policy: AbacPolicy): string[] {
    return policy.conditions.map(
      (c) => `${c.type}${c.attribute !== undefined ? `(${c.attribute})` : ""}`
    );
  }

  private async publishEvaluation(
    context: AbacContext,
    policy: AbacPolicy,
    result: AuthorizationResult
  ): Promise<void> {
    if (this.eventBus === undefined) return;

    await this.eventBus.publish({
      id: randomUUID(),
      name: "SecurityAuditEvent",
      occurredAt: new Date(),
      payload: {
        eventType: "abac.evaluation",
        identityId: context.identity.id,
        action: context.action,
        resource: context.resource,
        outcome: result.authorized ? "success" : "failure",
        details: `Policy "${policy.name}" (${policy.id}): ${result.reason ?? "evaluated"}`,
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["SecurityAuditEvent"]);
  }
}
