import type { DomainEvent, GatewayEventMap } from "../../domain/events/index.js";

export type EventMap<TEvents> = {
  readonly [TName in keyof TEvents]: DomainEvent<Extract<TName, string>>;
};

export interface EventBus<
  TEvents extends EventMap<TEvents> = GatewayEventMap
> {
  publish<TName extends EventName<TEvents>>(
    event: TEvents[TName]
  ): Promise<PublishResult<TEvents[TName]>>;
  subscribe<TName extends EventName<TEvents>>(
    eventName: TName,
    handler: EventHandler<TEvents[TName]>
  ): EventSubscription;
  once<TName extends EventName<TEvents>>(
    eventName: TName,
    handler: EventHandler<TEvents[TName]>
  ): EventSubscription;
  unsubscribe<TName extends EventName<TEvents>>(
    eventName: TName,
    handler: EventHandler<TEvents[TName]>
  ): boolean;
  clear(eventName?: EventName<TEvents>): void;
}

export type EventName<TEvents extends EventMap<TEvents>> = Extract<
  keyof TEvents,
  string
>;

export interface PublishResult<TEvent extends DomainEvent = DomainEvent> {
  readonly event: TEvent;
  readonly listenerCount: number;
  readonly failures: readonly ListenerExecutionFailure[];
}

export interface ListenerExecutionFailure {
  readonly listenerIndex: number;
  readonly error: Error;
}

export type EventHandler<TEvent extends DomainEvent> = (
  event: TEvent
) => Promise<void> | void;

export interface EventSubscription {
  unsubscribe(): void;
}

export function createInProcessEventBus<
  TEvents extends EventMap<TEvents> = GatewayEventMap
>(): EventBus<TEvents> {
  return new InProcessEventBus<TEvents>();
}

class InProcessEventBus<TEvents extends EventMap<TEvents>>
  implements EventBus<TEvents>
{
  private readonly listeners = new Map<
    EventName<TEvents>,
    ListenerEntry<TEvents[EventName<TEvents>]>[]
  >();

  public async publish<TName extends EventName<TEvents>>(
    event: TEvents[TName]
  ): Promise<PublishResult<TEvents[TName]>> {
    const entries = [...(this.listeners.get(event.name as TName) ?? [])] as
      | ListenerEntry<TEvents[TName]>[]
      | undefined;

    if (entries === undefined || entries.length === 0) {
      return {
        event,
        listenerCount: 0,
        failures: []
      };
    }

    const failures: ListenerExecutionFailure[] = [];

    for (const [listenerIndex, entry] of entries.entries()) {
      if (entry.once) {
        this.unsubscribe(event.name as TName, entry.handler);
      }

      try {
        await entry.handler(event);
      } catch (error) {
        failures.push({
          listenerIndex,
          error: toError(error)
        });
      }
    }

    return {
      event,
      listenerCount: entries.length,
      failures
    };
  }

  public subscribe<TName extends EventName<TEvents>>(
    eventName: TName,
    handler: EventHandler<TEvents[TName]>
  ): EventSubscription;

  public subscribe<TName extends EventName<TEvents>>(
    eventName: TName,
    handler: EventHandler<TEvents[TName]>
  ): EventSubscription {
    this.addListener(eventName, handler, false);

    return {
      unsubscribe: () => {
        this.unsubscribe(eventName, handler);
      }
    };
  }

  public once<TName extends EventName<TEvents>>(
    eventName: TName,
    handler: EventHandler<TEvents[TName]>
  ): EventSubscription {
    this.addListener(eventName, handler, true);

    return {
      unsubscribe: () => {
        this.unsubscribe(eventName, handler);
      }
    };
  }

  public unsubscribe<TName extends EventName<TEvents>>(
    eventName: TName,
    handler: EventHandler<TEvents[TName]>
  ): boolean {
    const entries = this.listeners.get(eventName);

    if (entries === undefined) {
      return false;
    }

    const nextEntries = entries.filter((entry) => entry.handler !== handler);

    if (nextEntries.length === entries.length) {
      return false;
    }

    if (nextEntries.length === 0) {
      this.listeners.delete(eventName);
    } else {
      this.listeners.set(
        eventName,
        nextEntries as ListenerEntry<TEvents[EventName<TEvents>]>[]
      );
    }

    return true;
  }

  public clear(eventName?: EventName<TEvents>): void {
    if (eventName === undefined) {
      this.listeners.clear();
      return;
    }

    this.listeners.delete(eventName);
  }

  private addListener<TName extends EventName<TEvents>>(
    eventName: TName,
    handler: EventHandler<TEvents[TName]>,
    once: boolean
  ): void {
    const entries = this.listeners.get(eventName) ?? [];

    entries.push({
      handler,
      once
    } as ListenerEntry<TEvents[EventName<TEvents>]>);

    this.listeners.set(eventName, entries);
  }
}

interface ListenerEntry<TEvent extends DomainEvent> {
  readonly handler: EventHandler<TEvent>;
  readonly once: boolean;
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}
