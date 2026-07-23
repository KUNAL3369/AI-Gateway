# AIGateway Architecture Freeze

This document records the implementation baseline after architecture review.

## Product Positioning

AIGateway is a local AI traffic control plane for coding assistants.

It should grow toward an "NGINX for LLMs" model while keeping V1 practical and shippable.

## V1 Priorities

- Fastify gateway exposing `/v1`
- OpenAI-compatible request surface
- Single `gateway.json` config file
- CLI-first management
- Config hot reload
- Request context
- Provider plugin contract
- Provider registry
- Request middleware pipeline
- Project affinity
- Model aliases
- Account scheduler
- Retry engine contract
- Circuit breaker contract
- Event bus contract
- Status, accounts, providers, routes, metrics endpoints
- Pino logging contract

## Deferred

- SQLite
- React dashboard
- Persistent history
- Plugin loading
- Cache implementation
- WebSocket/SSE runtime transport
- Installer and service packaging

## V1 Config Shape

```json
{
  "server": {},
  "providers": {},
  "accounts": [],
  "aliases": {},
  "affinity": {}
}
```

## Request Pipeline

```txt
Receive
Validate
Detect Client
Resolve Alias
Resolve Project Affinity
Schedule Account
Call Provider
Retry if needed
Normalize Response
Emit Events
Record Metrics
Log
```
