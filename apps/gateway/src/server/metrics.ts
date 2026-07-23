/**
 * Metrics infrastructure for the AIGateway.
 *
 * Provides:
 * - OTelMetricsRegistry: wraps OTel SDK instruments behind MetricsRegistry interface
 * - setupEventMetrics: subscribes to gateway + security events and records metrics
 * - createMetricsHandler: returns a Fastify request handler for GET /metrics
 *
 * This module lives in the gateway layer because it depends on OTel SDK packages.
 * The core MetricsRegistry interface is in @aigateway/core with zero external deps.
 */

import {
  type Meter,
  type Counter as OtelCounter,
  type Histogram as OtelHistogram,
  type UpDownCounter as OtelUpDownCounter,
  type Attributes
} from "@opentelemetry/api";
import {
  MeterProvider,
  InMemoryMetricExporter,
  PeriodicExportingMetricReader,
  AggregationTemporality,
  type IMetricReader
} from "@opentelemetry/sdk-metrics";
import { PrometheusSerializer } from "@opentelemetry/exporter-prometheus";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  ATTR_SERVICE_NAME,
  ATTR_SERVICE_VERSION
} from "@opentelemetry/semantic-conventions";
import type { FastifyRequest, FastifyReply } from "fastify";
import type { EventBus, GatewayEventMap, MetricsRegistry } from "@aigateway/core";
import {
  type Counter,
  type Histogram,
  type UpDownCounter,
  type Gauge,
  NoopMetricsRegistry
} from "@aigateway/core";
import type { SecurityEventMap } from "@aigateway/core";

// ---------------------------------------------------------------------------
// OTel-level instrument wrapping
// ---------------------------------------------------------------------------

class OTelCounterImpl implements Counter {
  private readonly counter: OtelCounter;

  public constructor(counter: OtelCounter) {
    this.counter = counter;
  }

  public add(value: number, attributes?: Record<string, string>): void {
    this.counter.add(value, attributes as Attributes);
  }
}

class OTelHistogramImpl implements Histogram {
  private readonly histogram: OtelHistogram;

  public constructor(histogram: OtelHistogram) {
    this.histogram = histogram;
  }

  public record(value: number, attributes?: Record<string, string>): void {
    this.histogram.record(value, attributes as Attributes);
  }
}

class OTelUpDownCounterImpl implements UpDownCounter {
  private readonly counter: OtelUpDownCounter;

  public constructor(counter: OtelUpDownCounter) {
    this.counter = counter;
  }

  public add(value: number, attributes?: Record<string, string>): void {
    this.counter.add(value, attributes as Attributes);
  }
}

/**
 * Gauge implementation using stored values with ObservableGauge callback.
 * OTel JS does not have a push-based Gauge — we store the latest value
 * per attribute-set and read it during the ObservableGauge callback.
 */
class OTelGaugeImpl implements Gauge {
  private readonly meter: Meter;
  private readonly name: string;
  private readonly description: string | undefined;
  private readonly stored = new Map<string, { value: number; attrs: Attributes }>();

  public constructor(meter: Meter, name: string, description?: string) {
    this.meter = meter;
    this.name = name;
    this.description = description;

    // Create the ObservableGauge with a callback that reads stored values
    const gauge = meter.createObservableGauge(name, {
      ...(description !== undefined ? { description } : {})
    });
    gauge.addCallback((observableResult) => {
      for (const entry of this.stored.values()) {
        observableResult.observe(entry.value, entry.attrs);
      }
    });
  }

  public set(value: number, attributes?: Record<string, string>): void {
    const key = attributes !== undefined ? JSON.stringify(attributes) : "__default__";
    this.stored.set(key, { value, attrs: (attributes ?? {}) as Attributes });
  }
}

// ---------------------------------------------------------------------------
// OTelMetricsRegistry
// ---------------------------------------------------------------------------

export class OTelMetricsRegistry implements MetricsRegistry {
  private readonly meter: Meter;
  private readonly provider: MeterProvider;

  public constructor(
    serviceName: string = "aigateway",
    serviceVersion?: string,
    readers?: IMetricReader[]
  ) {
    const resource = resourceFromAttributes({
      [ATTR_SERVICE_NAME]: serviceName,
      ...(serviceVersion !== undefined ? { [ATTR_SERVICE_VERSION]: serviceVersion } : {})
    });

    this.provider = new MeterProvider({
      resource,
      ...(readers !== undefined && readers.length > 0 ? { readers } : {})
    });
    this.meter = this.provider.getMeter(serviceName, serviceVersion);
  }

  public createCounter(name: string, options?: { description?: string; unit?: string }): Counter {
    const otelCounter = this.meter.createCounter(name, {
      ...(options?.description !== undefined ? { description: options.description } : {})
    });
    return new OTelCounterImpl(otelCounter);
  }

  public createHistogram(name: string, options?: { description?: string; unit?: string }): Histogram {
    const otelHistogram = this.meter.createHistogram(name, {
      ...(options?.description !== undefined ? { description: options.description } : {}),
      unit: options?.unit ?? "ms"
    });
    return new OTelHistogramImpl(otelHistogram);
  }

  public createUpDownCounter(name: string, options?: { description?: string; unit?: string }): UpDownCounter {
    const otelCounter = this.meter.createUpDownCounter(name, {
      ...(options?.description !== undefined ? { description: options.description } : {})
    });
    return new OTelUpDownCounterImpl(otelCounter);
  }

  public createGauge(name: string, options?: { description?: string; unit?: string }): Gauge {
    return new OTelGaugeImpl(this.meter, name, options?.description);
  }

  /**
   * Get the underlying MeterProvider (for advanced OTel operations).
   */
  public getProvider(): MeterProvider {
    return this.provider;
  }
}

// ---------------------------------------------------------------------------
// Metrics data structure (collected instruments)
// ---------------------------------------------------------------------------

interface MetricInstruments {
  // Request metrics
  readonly requestsTotal: Counter;
  readonly requestDuration: Histogram;
  readonly requestInFlight: UpDownCounter;

  // Auth metrics
  readonly authAttempts: Counter;
  readonly authSuccesses: Counter;
  readonly authFailures: Counter;

  // Rate limit / quota
  readonly rateLimitHits: Counter;
  readonly quotaExceeded: Counter;

  // Circuit breaker
  readonly circuitTransitions: Counter;
  readonly circuitFailures: Counter;
  readonly circuitSuccesses: Counter;
  readonly circuitState: Gauge;

  // Account
  readonly accountStatusChanges: Counter;
  readonly accountCooldowns: Counter;

  // Scheduler
  readonly schedulerAttempts: Counter;
  readonly schedulerSelections: Counter;
  readonly schedulerNoCandidates: Counter;

  // Provider
  readonly providerFailures: Counter;

  // Retry
  readonly retryAttempts: Counter;
  readonly retrySuccesses: Counter;
  readonly retryExhausted: Counter;

  // System
  readonly up: Gauge;
}

function createInstruments(registry: MetricsRegistry): MetricInstruments {
  return {
    // Request metrics
    requestsTotal: registry.createCounter("aigateway.requests.total", {
      description: "Total number of HTTP requests"
    }),
    requestDuration: registry.createHistogram("aigateway.request.duration", {
      description: "Request duration in milliseconds"
    }),
    requestInFlight: registry.createUpDownCounter("aigateway.request.in_flight", {
      description: "Number of requests currently in flight"
    }),

    // Auth metrics
    authAttempts: registry.createCounter("aigateway.auth.attempts", {
      description: "Total authentication attempts"
    }),
    authSuccesses: registry.createCounter("aigateway.auth.successes", {
      description: "Successful authentications"
    }),
    authFailures: registry.createCounter("aigateway.auth.failures", {
      description: "Failed authentications"
    }),

    // Rate limit / quota
    rateLimitHits: registry.createCounter("aigateway.rate_limit.hits", {
      description: "Rate limit exceeded events"
    }),
    quotaExceeded: registry.createCounter("aigateway.quota.exceeded", {
      description: "Quota exceeded events"
    }),

    // Circuit breaker
    circuitTransitions: registry.createCounter("aigateway.circuit.transitions", {
      description: "Circuit breaker state transitions"
    }),
    circuitFailures: registry.createCounter("aigateway.circuit.failures", {
      description: "Circuit breaker recorded failures"
    }),
    circuitSuccesses: registry.createCounter("aigateway.circuit.successes", {
      description: "Circuit breaker recorded successes"
    }),
    circuitState: registry.createGauge("aigateway.circuit.state", {
      description: "Circuit breaker state (1=closed, 2=half-open, 3=open)"
    }),

    // Account
    accountStatusChanges: registry.createCounter("aigateway.account.status_changes", {
      description: "Account status changes"
    }),
    accountCooldowns: registry.createCounter("aigateway.account.cooldowns", {
      description: "Account cooldown events"
    }),

    // Scheduler
    schedulerAttempts: registry.createCounter("aigateway.scheduler.attempts", {
      description: "Scheduler selection attempts"
    }),
    schedulerSelections: registry.createCounter("aigateway.scheduler.selections", {
      description: "Successful scheduler selections"
    }),
    schedulerNoCandidates: registry.createCounter("aigateway.scheduler.no_candidates", {
      description: "Scheduler found no candidates"
    }),

    // Provider
    providerFailures: registry.createCounter("aigateway.provider.failures", {
      description: "Provider failures"
    }),

    // Retry
    retryAttempts: registry.createCounter("aigateway.retry.attempts", {
      description: "Retry attempts"
    }),
    retrySuccesses: registry.createCounter("aigateway.retry.successes", {
      description: "Successful retries"
    }),
    retryExhausted: registry.createCounter("aigateway.retry.exhausted", {
      description: "Exhausted retry attempts"
    }),

    // System
    up: registry.createGauge("aigateway.up", {
      description: "1 if the gateway is up"
    })
  };
}

// ---------------------------------------------------------------------------
// Event → metrics wiring
// ---------------------------------------------------------------------------

/**
 * Subscribe to all gateway and security events and update metrics accordingly.
 *
 * Returns cleanup functions that unsubscribe the listeners.
 */
export function setupEventMetrics(
  gatewayBus: EventBus<GatewayEventMap>,
  securityBus: EventBus<SecurityEventMap>,
  instruments: MetricInstruments
): { cleanup: () => void } {
  const subscriptions: Array<() => void> = [];

  // Simple helper to unsubscribe all
  const cleanup = (): void => {
    for (const unsub of subscriptions) {
      unsub();
    }
  };

  // --- Request lifecycle ---
  const reqStartSub = gatewayBus.subscribe("RequestStarted", (event) => {
    instruments.requestsTotal.add(1, {
      method: event.payload.client ?? "unknown",
      model: event.payload.model ?? "unknown"
    });
    instruments.requestInFlight.add(1);
  });
  subscriptions.push(() => { reqStartSub.unsubscribe(); });

  const reqCompleteSub = gatewayBus.subscribe("RequestCompleted", (event) => {
    instruments.requestDuration.record(event.payload.durationMs, {
      status: event.payload.status
    });
    instruments.requestInFlight.add(-1);
  });
  subscriptions.push(() => { reqCompleteSub.unsubscribe(); });

  // --- Auth ---
  const authSuccessSub = securityBus.subscribe("AuthenticationSucceeded", (event) => {
    instruments.authAttempts.add(1, { method: event.payload.method });
    instruments.authSuccesses.add(1, { method: event.payload.method });
  });
  subscriptions.push(() => { authSuccessSub.unsubscribe(); });

  const authFailSub = securityBus.subscribe("AuthenticationFailed", (event) => {
    instruments.authAttempts.add(1, { method: event.payload.method });
    instruments.authFailures.add(1, {
      method: event.payload.method,
      failure_code: event.payload.failureCode
    });
  });
  subscriptions.push(() => { authFailSub.unsubscribe(); });

  // --- Rate limit ---
  const rateLimitSub = securityBus.subscribe("RateLimitExceeded", (event) => {
    instruments.rateLimitHits.add(1, {
      rule: event.payload.rule
    });
  });
  subscriptions.push(() => { rateLimitSub.unsubscribe(); });

  // --- Quota ---
  const quotaSub = securityBus.subscribe("QuotaExceeded", (event) => {
    instruments.quotaExceeded.add(1, {
      scope: event.payload.scope
    });
  });
  subscriptions.push(() => { quotaSub.unsubscribe(); });

  // --- Circuit breaker ---
  const circuitOpenSub = gatewayBus.subscribe("CircuitOpened", (event) => {
    instruments.circuitTransitions.add(1, {
      account_id: event.payload.accountId,
      to: "open"
    });
    instruments.circuitState.set(3, { account_id: event.payload.accountId });
  });
  subscriptions.push(() => { circuitOpenSub.unsubscribe(); });

  const circuitClosedSub = gatewayBus.subscribe("CircuitClosed", (event) => {
    instruments.circuitTransitions.add(1, {
      account_id: event.payload.accountId,
      to: "closed"
    });
    instruments.circuitState.set(1, { account_id: event.payload.accountId });
  });
  subscriptions.push(() => { circuitClosedSub.unsubscribe(); });

  const circuitHalfOpenSub = gatewayBus.subscribe("CircuitHalfOpened", (event) => {
    instruments.circuitTransitions.add(1, {
      account_id: event.payload.accountId,
      to: "half_open"
    });
    instruments.circuitState.set(2, { account_id: event.payload.accountId });
  });
  subscriptions.push(() => { circuitHalfOpenSub.unsubscribe(); });

  const circuitFailureSub = gatewayBus.subscribe("CircuitFailureRecorded", (event) => {
    instruments.circuitFailures.add(1, {
      account_id: event.payload.accountId
    });
  });
  subscriptions.push(() => { circuitFailureSub.unsubscribe(); });

  const circuitSuccessSub = gatewayBus.subscribe("CircuitSuccessRecorded", (event) => {
    instruments.circuitSuccesses.add(1, {
      account_id: event.payload.accountId
    });
  });
  subscriptions.push(() => { circuitSuccessSub.unsubscribe(); });

  // --- Account ---
  const acctEnabledSub = gatewayBus.subscribe("AccountEnabled", (event) => {
    instruments.accountStatusChanges.add(1, {
      account_id: event.payload.accountId,
      to: "enabled"
    });
  });
  subscriptions.push(() => { acctEnabledSub.unsubscribe(); });

  const acctDisabledSub = gatewayBus.subscribe("AccountDisabled", (event) => {
    instruments.accountStatusChanges.add(1, {
      account_id: event.payload.accountId,
      to: "disabled"
    });
  });
  subscriptions.push(() => { acctDisabledSub.unsubscribe(); });

  const acctCooldownSub = gatewayBus.subscribe("AccountCooldownStarted", (event) => {
    instruments.accountCooldowns.add(1, {
      account_id: event.payload.accountId,
      reason: event.payload.reason
    });
  });
  subscriptions.push(() => { acctCooldownSub.unsubscribe(); });

  // --- Scheduler ---
  const schedStartSub = gatewayBus.subscribe("SchedulerStarted", (event) => {
    instruments.schedulerAttempts.add(1, {
      strategy: event.payload.strategy
    });
  });
  subscriptions.push(() => { schedStartSub.unsubscribe(); });

  const schedCompleteSub = gatewayBus.subscribe("SchedulerCompleted", (event) => {
    instruments.schedulerSelections.add(1, {
      strategy: event.payload.strategy
    });
  });
  subscriptions.push(() => { schedCompleteSub.unsubscribe(); });

  const schedNoCandSub = gatewayBus.subscribe("SchedulerNoCandidate", (event) => {
    instruments.schedulerNoCandidates.add(1, {
      strategy: event.payload.strategy
    });
  });
  subscriptions.push(() => { schedNoCandSub.unsubscribe(); });

  // --- Provider ---
  const providerFailSub = gatewayBus.subscribe("ProviderFailed", (event) => {
    instruments.providerFailures.add(1, {
      provider_id: event.payload.providerId
    });
  });
  subscriptions.push(() => { providerFailSub.unsubscribe(); });

  // --- Retry ---
  const retryStartSub = gatewayBus.subscribe("RetryStarted", (event) => {
    instruments.retryAttempts.add(1, {
      strategy: event.payload.strategy
    });
  });
  subscriptions.push(() => { retryStartSub.unsubscribe(); });

  const retrySucceedSub = gatewayBus.subscribe("RetrySucceeded", (event) => {
    instruments.retrySuccesses.add(1);
  });
  subscriptions.push(() => { retrySucceedSub.unsubscribe(); });

  const retryExhaustSub = gatewayBus.subscribe("RetryExhausted", (event) => {
    instruments.retryExhausted.add(1);
  });
  subscriptions.push(() => { retryExhaustSub.unsubscribe(); });

  // --- System ---
  instruments.up.set(1);

  return { cleanup };
}

// ---------------------------------------------------------------------------
// /metrics endpoint handler
// ---------------------------------------------------------------------------

export interface MetricsHandlerOptions {
  readonly exporter: InMemoryMetricExporter;
  readonly serializer: PrometheusSerializer;
}

/**
 * Create a Fastify request handler for GET /metrics.
 *
 * Collects all metrics from the exporter, serializes to Prometheus text format,
 * and returns with the appropriate content-type.
 */
export function createMetricsHandler(
  options: MetricsHandlerOptions
): (request: FastifyRequest, reply: FastifyReply) => Promise<void> {
  const { exporter, serializer } = options;

  return async (_request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    try {
      const metricsArr = exporter.getMetrics();

      if (metricsArr.length === 0) {
        reply.header("content-type", "text/plain; charset=utf-8");
        await reply.send("# no metrics collected yet\n");
        return;
      }

      // Serialize the most recent collection
      const latest = metricsArr[metricsArr.length - 1]!;
      const prometheusText = serializer.serialize(latest);

      reply.header("content-type", "text/plain; charset=utf-8; version=0.0.4");
      await reply.send(prometheusText);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      reply.status(500);
      await reply.send(`# error collecting metrics: ${msg}\n`);
    }
  };
}

// ---------------------------------------------------------------------------
// Convenience builder
// ---------------------------------------------------------------------------

/**
 * Create a fully-wired OTel metrics subsystem.
 *
 * Sets up:
 * - MeterProvider with InMemoryMetricExporter
 * - PrometheusSerializer
 * - All metric instruments
 * - Event bus listeners for both gateway and security events
 * - System metrics (version info gauge)
 *
 * Returns the registry, instruments, cleanup function, and metrics handler.
 */
export function createMetricsSubsystem(
  gatewayBus: EventBus<GatewayEventMap>,
  securityBus: EventBus<SecurityEventMap>,
  options?: {
    readonly serviceName?: string;
    readonly serviceVersion?: string;
    readonly enabled?: boolean;
  }
): {
  readonly registry: MetricsRegistry;
  readonly oTelRegistry: OTelMetricsRegistry;
  readonly instruments: MetricInstruments;
  readonly exporter: InMemoryMetricExporter;
  readonly serializer: PrometheusSerializer;
  readonly metricsHandler: ReturnType<typeof createMetricsHandler>;
  readonly cleanup: () => void;
} {
  // When disabled, return no-op versions
  if (options?.enabled === false) {
    const noop = new NoopMetricsRegistry();
    const fakeInstruments = createInstruments(noop);
    return {
      registry: noop,
      oTelRegistry: undefined as unknown as OTelMetricsRegistry,
      instruments: fakeInstruments,
      exporter: undefined as unknown as InMemoryMetricExporter,
      serializer: undefined as unknown as PrometheusSerializer,
      metricsHandler: async (_req, reply) => {
        reply.header("content-type", "text/plain; charset=utf-8");
        await reply.send("# metrics disabled (AIGATEWAY_METRICS_ENABLED=false)\n");
      },
      cleanup: () => {}
    };
  }

  // Create an in-memory exporter that stores metrics for the /metrics endpoint
  const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);

  // Options for the periodic reader: low interval so /metrics has fresh data
  const reader = new PeriodicExportingMetricReader({
    exporter,
    exportIntervalMillis: 1000
  });

  const oTelRegistry = new OTelMetricsRegistry(
    options?.serviceName,
    options?.serviceVersion,
    [reader]
  );

  const serializer = new PrometheusSerializer("aigateway_");

  const instruments = createInstruments(oTelRegistry);
  const { cleanup } = setupEventMetrics(gatewayBus, securityBus, instruments);
  const metricsHandler = createMetricsHandler({ exporter, serializer });

  return {
    registry: oTelRegistry,
    oTelRegistry,
    instruments,
    exporter,
    serializer,
    metricsHandler,
    cleanup
  };
}
