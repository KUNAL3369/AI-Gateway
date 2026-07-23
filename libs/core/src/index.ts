// ---------------------------------------------------------------------------
// AIGateway Core — public API barrel
// ---------------------------------------------------------------------------
// Some names are exported by multiple modules (accountNotFound, RetryPolicy).
// To avoid ambiguous re-export errors these are imported explicitly and
// the canonical version is re-exported here.
// ---------------------------------------------------------------------------

// Application (no conflicts)
export * from "./application/index.js";

// Domain (no conflicts with other modules — domain RetryPolicy is handled below)
export * from "./domain/index.js";

// Scheduler (no conflicts)
export * from "./scheduler/index.js";

// State (no conflicts)
export * from "./state/index.js";

// Account Manager — export everything except accountNotFound (handled below)
export {
  AccountManager,
  createAccountReadModel,
  accountAlreadyDisabled,
  accountAlreadyEnabled,
  duplicateAccount
} from "./account-manager/index.js";
export type {
  AccountManagerOptions,
  UniquenessReport,
  DuplicateEntry,
  AccountReadModel,
  AccountManagerError,
  AccountManagerErrorCode
} from "./account-manager/index.js";

// Circuit Breaker — export everything except accountNotFound (handled below)
export {
  CircuitBreaker,
  CircuitBreakerPolicy,
  createInitialState,
  createSnapshot,
  invalidTransition
} from "./circuit-breaker/index.js";
export type {
  CircuitBreakerOptions,
  CircuitState,
  CircuitBreakerMetricsSnapshot,
  AccountCircuitState,
  CircuitBreakerError,
  CircuitBreakerErrorCode
} from "./circuit-breaker/index.js";

// Retry — export everything (policy and retry-engine)
export {
  RetryEngine,
  RetryPolicy,
  SystemClock,
  FakeClock,
  FixedBackoff,
  LinearBackoff,
  ExponentialBackoff,
  ExponentialJitterBackoff,
  getBackoffCalculator,
  isRetryableError,
  createRetryContext,
  maxAttemptsExceeded,
  maxElapsedTimeExceeded,
  cancelled,
  nonRetryable
} from "./retry/index.js";
export type {
  RetryEngineOptions,
  ExecuteOptions,
  RetryContext,
  RetryFailureReason,
  RetryError,
  RetryErrorCode
} from "./retry/index.js";

// Observability
export * from "./observability/index.js";

// Cache
export * from "./cache/index.js";

// Health
export * from "./health/index.js";

// Routing
export * from "./routing/index.js";

// Secrets
export * from "./secrets/index.js";

// Tenancy
export * from "./tenancy/index.js";

// Billing
export * from "./billing/index.js";

// Security Module
export * from "./security/index.js";

// Storage
export * from "./storage/index.js";

// Plugin SDK
export * from "./plugin/index.js";

// Billing
export * from "./billing/index.js";

// Ambiguous-name exports — pick the canonical version.
// accountNotFound exists in both account-manager and circuit-breaker
// with different return types. Re-export from account-manager.
export { accountNotFound } from "./account-manager/index.js";
