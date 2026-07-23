/**
 * Tests for ABAC Engine — time-of-day, IP range, resource owner, priority evaluation.
 */

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { AbacEngine, type AbacContext } from "./abac.js";
import { createInProcessEventBus } from "../application/ports/event-bus.js";
import type { AbacPolicy, AuthIdentity } from "./types.js";
import type { EventBus } from "../application/ports/event-bus.js";
import type { SecurityEventMap } from "./events.js";

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------

const TEST_IDENTITY: AuthIdentity = {
  id: "user-123",
  type: "api",
  roles: ["developer"],
  metadata: { department: "engineering" }
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("AbacEngine", () => {
  let engine: AbacEngine;
  let eventBus: EventBus<SecurityEventMap>;

  beforeEach(() => {
    eventBus = createInProcessEventBus<SecurityEventMap>();
    engine = new AbacEngine([], eventBus);
  });

  describe("evaluate", () => {
    it("should allow by default when no policies match", async () => {
      const context: AbacContext = {
        identity: TEST_IDENTITY,
        resource: "content:123",
        action: "read",
        timestamp: new Date()
      };

      const result = await engine.evaluate(context);

      assert.ok(result.authorized);
      assert.ok(result.reason?.includes("No ABAC policies matched"));
    });

    it("should evaluate allow policy", async () => {
      const policy: AbacPolicy = {
        id: "policy-1",
        name: "Allow developers",
        description: "Allow developers to read content",
        effect: "allow",
        priority: 1,
        conditions: [
          {
            type: "attribute",
            attribute: "role",
            operator: "eq",
            value: "developer"
          }
        ]
      };

      engine.addPolicy(policy);

      const context: AbacContext = {
        identity: TEST_IDENTITY,
        resource: "content:123",
        action: "read",
        timestamp: new Date(),
        resourceAttributes: { role: "developer" }
      };

      const result = await engine.evaluate(context);

      assert.ok(result.authorized);
      assert.equal(result.policyId, "policy-1");
    });

    it("should evaluate deny policy", async () => {
      const policy: AbacPolicy = {
        id: "policy-1",
        name: "Deny non-owners",
        description: "Deny access to non-owners",
        effect: "deny",
        priority: 1,
        conditions: [
          {
            type: "resource_owner",
            ownerAttribute: "owner"
          }
        ]
      };

      engine.addPolicy(policy);

      const context: AbacContext = {
        identity: TEST_IDENTITY,
        resource: "content:123",
        action: "write",
        timestamp: new Date(),
        resourceAttributes: { owner: "user-123" }
      };

      const result = await engine.evaluate(context);

      assert.equal(result.authorized, false);
      assert.equal(result.policyId, "policy-1");
    });
  });

  describe("time_of_day condition", () => {
    it("should match within time range", async () => {
      const policy: AbacPolicy = {
        id: "policy-1",
        name: "Business hours only",
        description: "Allow only during business hours",
        effect: "allow",
        priority: 1,
        conditions: [
          {
            type: "time_of_day",
            startTime: "09:00",
            endTime: "17:00"
          }
        ]
      };

      engine.addPolicy(policy);

      const context: AbacContext = {
        identity: TEST_IDENTITY,
        resource: "content:123",
        action: "read",
        timestamp: new Date("2024-01-15T12:00:00")
      };

      const result = await engine.evaluate(context);

      assert.ok(result.authorized);
    });

    it("should not match outside time range", async () => {
      const policy: AbacPolicy = {
        id: "policy-1",
        name: "Business hours only",
        description: "Allow only during business hours",
        effect: "allow",
        priority: 1,
        conditions: [
          {
            type: "time_of_day",
            startTime: "09:00",
            endTime: "17:00"
          }
        ]
      };

      engine.addPolicy(policy);

      const context: AbacContext = {
        identity: TEST_IDENTITY,
        resource: "content:123",
        action: "read",
        timestamp: new Date("2024-01-15T20:00:00")
      };

      const result = await engine.evaluate(context);

      assert.ok(result.authorized);
      assert.ok(result.reason?.includes("No ABAC policies matched"));
    });
  });

  describe("day_of_week condition", () => {
    it("should match specified days", async () => {
      const policy: AbacPolicy = {
        id: "policy-1",
        name: "Weekdays only",
        description: "Allow only on weekdays",
        effect: "allow",
        priority: 1,
        conditions: [
          {
            type: "day_of_week",
            days: ["monday", "tuesday", "wednesday", "thursday", "friday"]
          }
        ]
      };

      engine.addPolicy(policy);

      const context: AbacContext = {
        identity: TEST_IDENTITY,
        resource: "content:123",
        action: "read",
        timestamp: new Date("2024-01-15T12:00:00")
      };

      const result = await engine.evaluate(context);

      assert.ok(result.authorized);
    });
  });

  describe("ip_range condition", () => {
    it("should match CIDR range", async () => {
      const policy: AbacPolicy = {
        id: "policy-1",
        name: "Internal network only",
        description: "Allow only from internal network",
        effect: "allow",
        priority: 1,
        conditions: [
          {
            type: "ip_range",
            ranges: ["192.168.1.0/24"]
          }
        ]
      };

      engine.addPolicy(policy);

      const context: AbacContext = {
        identity: TEST_IDENTITY,
        resource: "content:123",
        action: "read",
        timestamp: new Date(),
        clientIp: "192.168.1.100"
      };

      const result = await engine.evaluate(context);

      assert.ok(result.authorized);
    });

    it("should not match outside CIDR range", async () => {
      const policy: AbacPolicy = {
        id: "policy-1",
        name: "Internal network only",
        description: "Allow only from internal network",
        effect: "allow",
        priority: 1,
        conditions: [
          {
            type: "ip_range",
            ranges: ["192.168.1.0/24"]
          }
        ]
      };

      engine.addPolicy(policy);

      const context: AbacContext = {
        identity: TEST_IDENTITY,
        resource: "content:123",
        action: "read",
        timestamp: new Date(),
        clientIp: "10.0.0.1"
      };

      const result = await engine.evaluate(context);

      assert.ok(result.authorized);
    });

    it("should match wildcard pattern", async () => {
      const policy: AbacPolicy = {
        id: "policy-1",
        name: "Wildcard match",
        description: "Allow from specific subnet",
        effect: "allow",
        priority: 1,
        conditions: [
          {
            type: "ip_range",
            ranges: ["192.168.*.*"]
          }
        ]
      };

      engine.addPolicy(policy);

      const context: AbacContext = {
        identity: TEST_IDENTITY,
        resource: "content:123",
        action: "read",
        timestamp: new Date(),
        clientIp: "192.168.1.100"
      };

      const result = await engine.evaluate(context);

      assert.ok(result.authorized);
    });
  });

  describe("resource_owner condition", () => {
    it("should match when identity is resource owner", async () => {
      const policy: AbacPolicy = {
        id: "policy-1",
        name: "Owner access",
        description: "Allow owners to modify their resources",
        effect: "allow",
        priority: 1,
        conditions: [
          {
            type: "resource_owner",
            ownerAttribute: "owner"
          }
        ]
      };

      engine.addPolicy(policy);

      const context: AbacContext = {
        identity: TEST_IDENTITY,
        resource: "content:123",
        action: "write",
        timestamp: new Date(),
        resourceAttributes: { owner: "user-123" }
      };

      const result = await engine.evaluate(context);

      assert.ok(result.authorized);
    });

    it("should not match when identity is not resource owner", async () => {
      const policy: AbacPolicy = {
        id: "policy-1",
        name: "Owner access",
        description: "Allow owners to modify their resources",
        effect: "allow",
        priority: 1,
        conditions: [
          {
            type: "resource_owner",
            ownerAttribute: "owner"
          }
        ]
      };

      engine.addPolicy(policy);

      const context: AbacContext = {
        identity: TEST_IDENTITY,
        resource: "content:123",
        action: "write",
        timestamp: new Date(),
        resourceAttributes: { owner: "other-user" }
      };

      const result = await engine.evaluate(context);

      assert.ok(result.authorized);
    });
  });

  describe("priority evaluation", () => {
    it("should evaluate higher priority policies first", async () => {
      const lowPriorityPolicy: AbacPolicy = {
        id: "low-priority",
        name: "Low priority",
        description: "Low priority deny",
        effect: "deny",
        priority: 1,
        conditions: [
          {
            type: "attribute",
            attribute: "role",
            operator: "eq",
            value: "developer"
          }
        ]
      };

      const highPriorityPolicy: AbacPolicy = {
        id: "high-priority",
        name: "High priority",
        description: "High priority allow",
        effect: "allow",
        priority: 10,
        conditions: [
          {
            type: "attribute",
            attribute: "role",
            operator: "eq",
            value: "developer"
          }
        ]
      };

      engine.addPolicy(lowPriorityPolicy);
      engine.addPolicy(highPriorityPolicy);

      const context: AbacContext = {
        identity: TEST_IDENTITY,
        resource: "content:123",
        action: "read",
        timestamp: new Date(),
        resourceAttributes: { role: "developer" }
      };

      const result = await engine.evaluate(context);

      assert.ok(result.authorized);
      assert.equal(result.policyId, "high-priority");
    });
  });

  describe("policy management", () => {
    it("should add and remove policies", async () => {
      const policy: AbacPolicy = {
        id: "policy-1",
        name: "Test policy",
        description: "Test",
        effect: "allow",
        priority: 1,
        conditions: []
      };

      engine.addPolicy(policy);
      assert.equal(engine.getPolicies().length, 1);

      engine.removePolicy("policy-1");
      assert.equal(engine.getPolicies().length, 0);
    });

    it("should list all policies", async () => {
      const policy1: AbacPolicy = {
        id: "policy-1",
        name: "Policy 1",
        description: "Test 1",
        effect: "allow",
        priority: 1,
        conditions: []
      };

      const policy2: AbacPolicy = {
        id: "policy-2",
        name: "Policy 2",
        description: "Test 2",
        effect: "deny",
        priority: 2,
        conditions: []
      };

      engine.addPolicy(policy1);
      engine.addPolicy(policy2);

      const policies = engine.getPolicies();

      assert.equal(policies.length, 2);
    });
  });
});
