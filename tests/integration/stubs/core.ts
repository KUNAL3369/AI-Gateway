/**
 * Minimal stubs for @aigateway/core types.
 *
 * Provides only the type definitions and minimal implementations needed
 * by the enterprise routes. Does NOT re-implement any business logic.
 */

// ---------------------------------------------------------------------------
// Domain events (minimal stubs)
// ---------------------------------------------------------------------------

export interface DomainEvent<TName extends string = string, TPayload = unknown> {
  readonly id: string;
  readonly name: TName;
  readonly occurredAt: Date;
  readonly payload: TPayload;
}

export interface GatewayEventMap extends Record<string, DomainEvent> {
  readonly RequestStarted: DomainEvent<"RequestStarted", Record<string, unknown>>;
  readonly RequestCompleted: DomainEvent<"RequestCompleted", Record<string, unknown>>;
  readonly ProviderFailed: DomainEvent<"ProviderFailed", Record<string, unknown>>;
}

// ---------------------------------------------------------------------------
// Security events (minimal stub)
// ---------------------------------------------------------------------------

export interface SecurityEventMap extends Record<string, DomainEvent> {}

// ---------------------------------------------------------------------------
// Config types
// ---------------------------------------------------------------------------

export interface ServerConfig {
  readonly host: string;
  readonly port: number;
}

export interface ProviderConfig {
  readonly type: string;
  readonly baseUrl?: string;
  readonly enabled: boolean;
}

export interface ProviderAccount {
  readonly id: string;
  readonly providerId: string;
  readonly enabled: boolean;
}

export interface GatewayConfig {
  readonly server: ServerConfig;
  readonly providers: Readonly<Record<string, ProviderConfig>>;
  readonly accounts: readonly ProviderAccount[];
  readonly aliases: Readonly<Record<string, unknown>>;
  readonly affinity: Readonly<Record<string, unknown>>;
  readonly circuitBreaker?: {
    readonly failureThreshold: number;
    readonly resetTimeoutMs: number;
  };
  readonly retry?: {
    readonly maxAttempts: number;
    readonly backoffMultiplier: number;
  };
}

// ---------------------------------------------------------------------------
// EventBus stub
// ---------------------------------------------------------------------------

export type EventMap<TEvents> = {
  readonly [TName in keyof TEvents]: DomainEvent<Extract<TName, string>>;
};

export type EventName<TEvents extends EventMap<TEvents>> = Extract<keyof TEvents, string>;

export interface EventBus<TEvents extends EventMap<TEvents> = GatewayEventMap> {
  publish<TName extends EventName<TEvents>>(event: TEvents[TName]): Promise<{ event: TEvents[TName]; listenerCount: number; failures: never[] }>;
  subscribe<TName extends EventName<TEvents>>(eventName: TName, handler: (event: TEvents[TName]) => Promise<void> | void): { unsubscribe(): void };
  once<TName extends EventName<TEvents>>(eventName: TName, handler: (event: TEvents[TName]) => Promise<void> | void): { unsubscribe(): void };
  unsubscribe<TName extends EventName<TEvents>>(eventName: TName, handler: (event: TEvents[TName]) => void): boolean;
  clear(eventName?: EventName<TEvents>): void;
}

export function createInProcessEventBus<TEvents extends EventMap<TEvents> = GatewayEventMap>(): EventBus<TEvents> {
  const listeners = new Map<string, Array<{ handler: (event: unknown) => Promise<void> | void; once: boolean }>>();

  return {
    async publish(event: DomainEvent) {
      const handlers = listeners.get(event.name) ?? [];
      for (const entry of [...handlers]) {
        if (entry.once) {
          listeners.get(event.name)?.splice(listeners.get(event.name)!.indexOf(entry), 1);
        }
        try { await entry.handler(event); } catch { /* swallow */ }
      }
      return { event, listenerCount: handlers.length, failures: [] as never[] };
    },
    subscribe(eventName, handler) {
      const list = listeners.get(eventName as string) ?? [];
      list.push({ handler: handler as (event: unknown) => Promise<void> | void, once: false });
      listeners.set(eventName as string, list);
      return { unsubscribe() { /* stub */ } };
    },
    once(eventName, handler) {
      const list = listeners.get(eventName as string) ?? [];
      list.push({ handler: handler as (event: unknown) => Promise<void> | void, once: true });
      listeners.set(eventName as string, list);
      return { unsubscribe() { /* stub */ } };
    },
    unsubscribe() { return false; },
    clear() { listeners.clear(); },
  };
}

// ---------------------------------------------------------------------------
// ProviderPlugin (minimal stub)
// ---------------------------------------------------------------------------

export interface ProviderPlugin {
  name(): string;
  type(): string;
  listModels(): readonly string[];
  chat(): Promise<unknown>;
  embeddings(): Promise<unknown>;
}
