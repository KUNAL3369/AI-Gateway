import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createInProcessEventBus,
  createMiddlewarePipeline,
  createRequestContext,
  createRuntimeState
} from "../dist/index.js";

function createHarness() {
  const eventBus = createInProcessEventBus();
  const runtimeState = createRuntimeState({ eventBus });
  const pipeline = createMiddlewarePipeline({ eventBus, runtimeState });

  return { eventBus, runtimeState, pipeline };
}

test("createRequestContext creates a strongly shaped mutable context", () => {
  const abortController = new AbortController();
  const context = createRequestContext({
    requestId: "request-1",
    timestamp: "2026-07-11T00:00:00.000Z",
    client: "Cursor",
    workspace: "D:/work/crm",
    provider: "openai",
    account: "account-1",
    model: "coding",
    stream: true,
    attempt: 2,
    metadata: {
      source: "test"
    },
    abortSignal: abortController.signal
  });

  context.provider = "anthropic";
  context.metadata.extra = true;

  assert.equal(context.requestId, "request-1");
  assert.equal(context.client, "Cursor");
  assert.equal(context.provider, "anthropic");
  assert.equal(context.metadata.extra, true);
  assert.equal(context.abortSignal, abortController.signal);
  assert.deepEqual(context.trace.entries, []);
});

test("middleware pipeline executes middleware in registration order", async () => {
  const { pipeline } = createHarness();
  const context = createRequestContext({ requestId: "request-1" });
  const calls = [];

  pipeline
    .use("first", async (_context, next) => {
      calls.push("first:before");
      const result = await next();
      calls.push("first:after");
      return result;
    })
    .use("second", async (_context, next) => {
      calls.push("second:before");
      const result = await next();
      calls.push("second:after");
      return result;
    });

  const result = await pipeline.execute(context);

  assert.equal(result.status, "completed");
  assert.deepEqual(result.executed, ["first", "second"]);
  assert.deepEqual(calls, [
    "first:before",
    "second:before",
    "second:after",
    "first:after"
  ]);
});

test("middleware pipeline supports async middleware and context mutation", async () => {
  const { pipeline } = createHarness();
  const context = createRequestContext({
    requestId: "request-1",
    metadata: {
      count: 0
    }
  });

  pipeline
    .use("async-one", async (ctx, next) => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      ctx.metadata.count = Number(ctx.metadata.count) + 1;
      ctx.provider = "openai";
      return next();
    })
    .use("async-two", async (ctx, next) => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      ctx.metadata.count = Number(ctx.metadata.count) + 1;
      ctx.account = "account-1";
      return next();
    });

  const result = await pipeline.execute(context);

  assert.equal(result.status, "completed");
  assert.equal(context.provider, "openai");
  assert.equal(context.account, "account-1");
  assert.equal(context.metadata.count, 2);
});

test("middleware pipeline short circuits when middleware does not call next", async () => {
  const { pipeline } = createHarness();
  const context = createRequestContext({ requestId: "request-1" });
  const calls = [];

  pipeline
    .use("gate", (ctx) => {
      ctx.metadata.rejected = true;
      calls.push("gate");
    })
    .use("never", () => {
      calls.push("never");
    });

  const result = await pipeline.execute(context);

  assert.equal(result.status, "short-circuited");
  assert.equal(result.shortCircuitedBy, "gate");
  assert.deepEqual(result.executed, ["gate"]);
  assert.deepEqual(calls, ["gate"]);
  assert.equal(context.metadata.rejected, true);
});

test("middleware pipeline returns explicit short circuit results", async () => {
  const { pipeline } = createHarness();
  const context = createRequestContext({ requestId: "request-1" });

  pipeline.use("explicit", () => ({
    status: "short-circuited",
    executed: ["explicit"],
    shortCircuitedBy: "explicit"
  }));

  const result = await pipeline.execute(context);

  assert.equal(result.status, "short-circuited");
  assert.equal(result.shortCircuitedBy, "explicit");
});

test("middleware pipeline supports cancellation before execution", async () => {
  const { pipeline } = createHarness();
  const abortController = new AbortController();
  abortController.abort("user-cancelled");
  const context = createRequestContext({
    requestId: "request-1",
    abortSignal: abortController.signal
  });
  let called = false;

  pipeline.use("never", () => {
    called = true;
  });

  const result = await pipeline.execute(context);

  assert.equal(result.status, "cancelled");
  assert.equal(result.reason, "user-cancelled");
  assert.deepEqual(result.executed, []);
  assert.equal(called, false);
});

test("middleware pipeline supports cancellation during execution", async () => {
  const { pipeline } = createHarness();
  const abortController = new AbortController();
  const context = createRequestContext({
    requestId: "request-1",
    abortSignal: abortController.signal
  });

  pipeline
    .use("cancel", async (_ctx, next) => {
      abortController.abort("middleware-cancelled");
      return next();
    })
    .use("never", () => {
      throw new Error("should not execute");
    });

  const result = await pipeline.execute(context);

  assert.equal(result.status, "cancelled");
  assert.equal(result.reason, "middleware-cancelled");
  assert.deepEqual(result.executed, ["cancel"]);
});

test("middleware pipeline integrates with runtime state active requests", async () => {
  const { pipeline, runtimeState } = createHarness();
  const context = createRequestContext({
    requestId: "request-1",
    client: "Codex",
    workspace: "D:/AIGateway",
    model: "coding"
  });
  let activeDuringMiddleware;

  pipeline.use("inspect-active", async (_ctx, next) => {
    activeDuringMiddleware = runtimeState.getActiveRequest("request-1");
    return next();
  });

  await pipeline.execute(context);

  assert.equal(activeDuringMiddleware.requestId, "request-1");
  assert.equal(activeDuringMiddleware.client, "Codex");
  assert.equal(runtimeState.getActiveRequest("request-1"), undefined);
});

test("middleware pipeline integrates with EventBus request events", async () => {
  const { eventBus, pipeline } = createHarness();
  const context = createRequestContext({
    requestId: "request-1",
    client: "Cline",
    model: "coding"
  });
  const events = [];

  eventBus.subscribe("RequestStarted", (event) => {
    events.push(`${event.name}:${event.payload.requestId}:${event.payload.client}`);
  });
  eventBus.subscribe("RequestCompleted", (event) => {
    events.push(`${event.name}:${event.payload.requestId}:${event.payload.status}`);
  });

  pipeline.use("pass", (_ctx, next) => next());

  await pipeline.execute(context);

  assert.deepEqual(events, [
    "RequestStarted:request-1:Cline",
    "RequestCompleted:request-1:success"
  ]);
});

test("middleware pipeline records trace information", async () => {
  const { pipeline } = createHarness();
  const context = createRequestContext({ requestId: "request-1" });

  pipeline.use("trace-me", (_ctx, next) => next());

  await pipeline.execute(context);

  assert.deepEqual(
    context.trace.entries.map((entry) => entry.name),
    ["middleware:trace-me:start", "middleware:trace-me:end"]
  );
});

test("middleware pipeline rejects multiple next calls", async () => {
  const { pipeline, runtimeState } = createHarness();
  const context = createRequestContext({ requestId: "request-1" });

  pipeline.use("bad", async (_ctx, next) => {
    await next();
    await next();
  });

  await assert.rejects(
    () => pipeline.execute(context),
    /next\(\) called multiple times/
  );
  assert.equal(runtimeState.getActiveRequest("request-1"), undefined);
});
