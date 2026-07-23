import type { EventBus } from "../ports/event-bus.js";
import { addTrace, type RequestContext } from "../request-context.js";
import type {
  RuntimeState,
  RuntimeStateEventMap
} from "../../state/index.js";
import { createDomainEvent } from "../../domain/events/index.js";

export type MiddlewareNext = () => Promise<MiddlewareResult>;

export type Middleware<
  TContext extends RequestContext = RequestContext
> = (
  context: TContext,
  next: MiddlewareNext
) => Promise<MiddlewareResult | void> | MiddlewareResult | void;

export interface MiddlewarePipeline<TContext extends RequestContext = RequestContext> {
  use(name: string, middleware: Middleware<TContext>): MiddlewarePipeline<TContext>;
  execute(context: TContext): Promise<MiddlewareResult>;
}

export interface MiddlewarePipelineOptions {
  readonly eventBus: EventBus<RuntimeStateEventMap>;
  readonly runtimeState: RuntimeState;
}

export type MiddlewareResult =
  | {
      readonly status: "completed";
      readonly executed: readonly string[];
    }
  | {
      readonly status: "short-circuited";
      readonly executed: readonly string[];
      readonly shortCircuitedBy: string;
    }
  | {
      readonly status: "cancelled";
      readonly executed: readonly string[];
      readonly cancelledBy?: string;
      readonly reason?: unknown;
    };

export class PipelineCancelledError extends Error {
  public readonly reason: unknown;

  public constructor(reason: unknown) {
    super("Request pipeline cancelled");
    this.name = "PipelineCancelledError";
    this.reason = reason;
  }
}

export function createMiddlewarePipeline<
  TContext extends RequestContext = RequestContext
>(options: MiddlewarePipelineOptions): MiddlewarePipeline<TContext> {
  return new DefaultMiddlewarePipeline<TContext>(options);
}

class DefaultMiddlewarePipeline<TContext extends RequestContext>
  implements MiddlewarePipeline<TContext>
{
  private readonly entries: MiddlewareEntry<TContext>[] = [];
  private readonly eventBus: EventBus<RuntimeStateEventMap>;
  private readonly runtimeState: RuntimeState;

  public constructor(options: MiddlewarePipelineOptions) {
    this.eventBus = options.eventBus;
    this.runtimeState = options.runtimeState;
  }

  public use(
    name: string,
    middleware: Middleware<TContext>
  ): MiddlewarePipeline<TContext> {
    this.entries.push({ name, middleware });
    return this;
  }

  public async execute(context: TContext): Promise<MiddlewareResult> {
    const executed: string[] = [];
    let finalResult: MiddlewareResult | undefined;
    let failed = false;

    await this.runtimeState.startRequest({
      requestId: context.requestId,
      startedAt: context.timestamp,
      ...(context.client === undefined ? {} : { client: context.client }),
      ...(context.workspace === undefined ? {} : { workspace: context.workspace }),
      ...(context.model === undefined ? {} : { model: context.model }),
      ...(context.provider === undefined ? {} : { providerId: context.provider }),
      ...(context.account === undefined ? {} : { accountId: context.account }),
      attempt: context.attempt
    });

    await this.eventBus.publish(
      createDomainEvent("RequestStarted", {
        requestId: context.requestId,
        ...(context.client === undefined ? {} : { client: context.client }),
        ...(context.workspace === undefined ? {} : { workspace: context.workspace }),
        ...(context.model === undefined ? {} : { model: context.model })
      })
    );

    try {
      finalResult = await this.dispatch(0, context, executed);
      return finalResult;
    } catch (error) {
      failed = true;

      if (error instanceof PipelineCancelledError) {
        finalResult = {
          status: "cancelled",
          executed,
          reason: error.reason
        };
        return finalResult;
      }

      throw error;
    } finally {
      await this.runtimeState.completeRequest(context.requestId);

      await this.eventBus.publish(
        createDomainEvent("RequestCompleted", {
          requestId: context.requestId,
          status:
            failed || finalResult?.status === "cancelled" ? "failed" : "success",
          durationMs: elapsedMilliseconds(context.timestamp)
        })
      );
    }
  }

  private async dispatch(
    index: number,
    context: TContext,
    executed: string[]
  ): Promise<MiddlewareResult> {
    this.throwIfCancelled(context);

    const entry = this.entries[index];

    if (entry === undefined) {
      return {
        status: "completed",
        executed
      };
    }

    executed.push(entry.name);
    addTrace(context, `middleware:${entry.name}:start`);

    let nextCalled = false;
    const next = async (): Promise<MiddlewareResult> => {
      if (nextCalled) {
        throw new Error(`next() called multiple times in middleware ${entry.name}`);
      }

      nextCalled = true;
      return this.dispatch(index + 1, context, executed);
    };

    const result = await entry.middleware(context, next);
    this.throwIfCancelled(context, entry.name);
    addTrace(context, `middleware:${entry.name}:end`);

    if (result !== undefined) {
      return result;
    }

    if (nextCalled) {
      return {
        status: "completed",
        executed
      };
    }

    return {
      status: "short-circuited",
      executed,
      shortCircuitedBy: entry.name
    };
  }

  private throwIfCancelled(context: TContext, cancelledBy?: string): void {
    if (!context.abortSignal.aborted) {
      return;
    }

    throw new PipelineCancelledError(
      context.abortSignal.reason ?? cancelledBy ?? "aborted"
    );
  }
}

interface MiddlewareEntry<TContext extends RequestContext> {
  readonly name: string;
  readonly middleware: Middleware<TContext>;
}

function elapsedMilliseconds(timestamp: string): number {
  const startedAt = Date.parse(timestamp);

  if (Number.isNaN(startedAt)) {
    return 0;
  }

  return Math.max(0, Date.now() - startedAt);
}
