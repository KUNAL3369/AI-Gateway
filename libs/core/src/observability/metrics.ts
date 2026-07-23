/**
 * MetricsRegistry — abstract interface for recording metrics.
 *
 * Domain modules depend on this interface; the concrete implementation
 * lives in the gateway layer where OTel/Prometheus dependencies are
 * managed. A NoopMetricsRegistry is provided for testing.
 */

// ---------------------------------------------------------------------------
// Instrument interfaces
// ---------------------------------------------------------------------------

export interface MetricOptions {
  readonly description?: string;
  readonly unit?: string;
}

export interface Counter {
  add(value: number, attributes?: Record<string, string>): void;
}

export interface Histogram {
  record(value: number, attributes?: Record<string, string>): void;
}

export interface UpDownCounter {
  add(value: number, attributes?: Record<string, string>): void;
}

export interface Gauge {
  set(value: number, attributes?: Record<string, string>): void;
}

// ---------------------------------------------------------------------------
// MetricsRegistry interface
// ---------------------------------------------------------------------------

export interface MetricsRegistry {
  createCounter(name: string, options?: MetricOptions): Counter;
  createHistogram(name: string, options?: MetricOptions): Histogram;
  createUpDownCounter(name: string, options?: MetricOptions): UpDownCounter;
  createGauge(name: string, options?: MetricOptions): Gauge;
}

// ---------------------------------------------------------------------------
// Noop implementation
// ---------------------------------------------------------------------------

class NoopCounter implements Counter {
  public add(_value: number, _attributes?: Record<string, string>): void {
    // no-op
  }
}

class NoopHistogram implements Histogram {
  public record(_value: number, _attributes?: Record<string, string>): void {
    // no-op
  }
}

class NoopUpDownCounter implements UpDownCounter {
  public add(_value: number, _attributes?: Record<string, string>): void {
    // no-op
  }
}

class NoopGauge implements Gauge {
  public set(_value: number, _attributes?: Record<string, string>): void {
    // no-op
  }
}

/**
 * MetricsRegistry that records nothing. Safe to use as a default
 * when observability is not configured.
 */
export class NoopMetricsRegistry implements MetricsRegistry {
  public createCounter(_name: string, _options?: MetricOptions): Counter {
    return new NoopCounter();
  }

  public createHistogram(_name: string, _options?: MetricOptions): Histogram {
    return new NoopHistogram();
  }

  public createUpDownCounter(
    _name: string,
    _options?: MetricOptions
  ): UpDownCounter {
    return new NoopUpDownCounter();
  }

  public createGauge(_name: string, _options?: MetricOptions): Gauge {
    return new NoopGauge();
  }
}
