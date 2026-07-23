# Plugin Examples

This directory contains example plugins demonstrating each of the 7 plugin types.

## Quick Start

```typescript
import { PluginRegistry, PluginLifecycleManager } from "@aigateway/core";
import { LoggingBillingHook } from "@aigateway/core";
import { BillingPluginAdapter } from "@aigateway/core";

// 1. Create the registry and lifecycle manager
const registry = new PluginRegistry();
const lifecycle = new PluginLifecycleManager(registry);

// 2. Wrap an existing component as a plugin
const billingPlugin = new BillingPluginAdapter(
  new LoggingBillingHook(),
  { id: "billing:logger", name: "Usage Logger" }
);

// 3. Register, initialise, and start
await registry.register(billingPlugin);
await lifecycle.initialize("billing:logger");
await lifecycle.start("billing:logger");

// 4. Use — the plugin wraps the original interface
billingPlugin.onRequestComplete(usageRecord);

// 5. Shutdown
await lifecycle.shutdownAllPlugins();
```

## Examples

| Example | Type | File | Description |
|---------|------|------|-------------|
| Caching Proxy | `provider` | `caching-proxy-provider.ts` | Adds response caching around any provider |
| Rate Limit Policy | `policy` | `rate-limit-policy.ts` | Dynamic rate limiting rules per tenant |
| WebSocket Notifier | `notification` | `websocket-notifier.ts` | Real-time event broadcasting |
| Audit Storage | `storage` | `audit-storage-plugin.ts` | SQLite-backed audit log storage |
| Custom Scoring | `routing` | `custom-scoring.ts` | Custom routing dimension |
| JWT Auth Plugin | `auth` | `jwt-auth-plugin.ts` | JWT-based authentication |
| Cost Tracker | `billing` | `cost-tracker.ts` | Usage cost tracking and alerts |
