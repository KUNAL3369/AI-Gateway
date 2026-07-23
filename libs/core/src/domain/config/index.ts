import type { ProjectAffinityRule } from "../affinity/index.js";
import type { ProviderAccount } from "../account/index.js";
import type { ModelAlias } from "../model/index.js";

export interface GatewayConfig {
  readonly server: ServerConfig;
  readonly providers: Readonly<Record<string, ProviderConfig>>;
  readonly accounts: readonly ProviderAccount[];
  readonly aliases: Readonly<Record<string, ModelAlias>>;
  readonly affinity: Readonly<Record<string, ProjectAffinityRule>>;
  readonly circuitBreaker?: CircuitBreakerConfig;
  readonly retry?: RetryConfig;
}

export interface CircuitBreakerConfig {
  readonly failureThreshold: number;
  readonly successThreshold: number;
  readonly cooldownDurationMs: number;
  readonly halfOpenMaxRequests: number;
  readonly rollingWindowMs: number;
}

export interface ServerConfig {
  readonly host: string;
  readonly port: number;
}

export interface ProviderConfig {
  readonly type: string;
  readonly baseUrl?: string;
  readonly enabled: boolean;
}

export interface RetryConfig {
  readonly maxAttempts: number;
  readonly initialDelayMs: number;
  readonly maxDelayMs: number;
  readonly backoffStrategy: BackoffStrategy;
  readonly maxElapsedTimeMs: number;
}

export type BackoffStrategy =
  | "fixed"
  | "linear"
  | "exponential"
  | "exponential_jitter";
