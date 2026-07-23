import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  NoopMetricsRegistry,
  type Counter,
  type Histogram,
  type UpDownCounter,
  type Gauge
} from "./metrics.js";

describe("NoopMetricsRegistry", () => {
  it("creates a counter that does not throw", () => {
    const registry = new NoopMetricsRegistry();
    const counter = registry.createCounter("test_counter", { description: "test" });
    assert.ok(counter);
    assert.doesNotThrow(() => counter.add(1));
    assert.doesNotThrow(() => counter.add(5, { label: "value" }));
  });

  it("creates a histogram that does not throw", () => {
    const registry = new NoopMetricsRegistry();
    const histogram = registry.createHistogram("test_histogram");
    assert.ok(histogram);
    assert.doesNotThrow(() => histogram.record(42));
    assert.doesNotThrow(() => histogram.record(100, { model: "gpt-4" }));
  });

  it("creates an updown counter that does not throw", () => {
    const registry = new NoopMetricsRegistry();
    const counter = registry.createUpDownCounter("test_updown");
    assert.ok(counter);
    assert.doesNotThrow(() => counter.add(1));
    assert.doesNotThrow(() => counter.add(-1));
  });

  it("creates a gauge that does not throw", () => {
    const registry = new NoopMetricsRegistry();
    const gauge = registry.createGauge("test_gauge");
    assert.ok(gauge);
    assert.doesNotThrow(() => gauge.set(42));
    assert.doesNotThrow(() => gauge.set(0, { account: "acct-1" }));
  });

  it("returns independent instruments for the same name", () => {
    const registry = new NoopMetricsRegistry();
    const c1 = registry.createCounter("same");
    const c2 = registry.createCounter("same");
    assert.notEqual(c1, c2);
  });

  it("all instruments are distinct types", () => {
    const registry = new NoopMetricsRegistry();
    const counter: Counter = registry.createCounter("c");
    const histogram: Histogram = registry.createHistogram("h");
    const updown: UpDownCounter = registry.createUpDownCounter("u");
    const gauge: Gauge = registry.createGauge("g");
    assert.ok(counter);
    assert.ok(histogram);
    assert.ok(updown);
    assert.ok(gauge);
  });
});
