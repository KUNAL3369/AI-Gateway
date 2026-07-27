# Roadmap — AIGateway

This document outlines the planned evolution of AIGateway. Priorities are based on community feedback, production needs, and competitive analysis.

## Current Release: v1.0.0 (Stable)

**Released:** 2026-07-22

Core features:
- OpenAI-compatible API proxy
- 7 provider adapters (OpenAI, Anthropic, Google, OpenRouter, DeepSeek, Mistral, Generic)
- 6 routing strategies with adaptive routing
- Enterprise security (API Key, JWT, OAuth2, SSO, MFA, RBAC)
- Rate limiting (sliding window, token bucket, concurrent)
- Response caching (in-memory, Redis, semantic)
- 5 SDKs (TypeScript, Python, Go, Java, .NET)
- Kubernetes-native deployment (Helm, Kustomize, blue/green, canary)
- Dashboard with real-time monitoring
- CLI with diagnostics and benchmarking

---

## v1.1.0 — Enterprise Providers (Planned)

**Target:** Q3 2026

Priority: High — Blocks enterprise adoption

| Feature | Status | Impact |
|---------|--------|--------|
| Azure OpenAI provider | Planned | Enterprise adoption |
| AWS Bedrock provider | Planned | Enterprise adoption |
| Per-model rate limits | Planned | Cost control |
| Automated key rotation | Planned | Security best practice |

---

## v1.2.0 — Operational Excellence (Planned)

**Target:** Q3-Q4 2026

Priority: Medium — Improves production operations

| Feature | Status | Impact |
|---------|--------|--------|
| Cache invalidation API | Planned | Cache correctness |
| Webhook support | Planned | Event-driven integrations |
| Contract testing | Planned | Provider API stability |
| Load testing in CI | Planned | Performance regression detection |
| Container signing (cosign) | Planned | Supply chain security |

---

## v1.3.0 — Developer Experience (Planned)

**Target:** Q4 2026

Priority: Medium — Improves adoption

| Feature | Status | Impact |
|---------|--------|--------|
| Documentation site (VitePress) | Planned | Better docs UX |
| Interactive playground | Planned | Developer onboarding |
| SDK publish automation | Planned | Easy SDK installation |
| Prettier + editorconfig | Planned | Code consistency |

---

## v2.0.0 — Next Generation (Future)

**Target:** 2027

Long-term vision:

| Feature | Status | Impact |
|---------|--------|--------|
| WebSocket streaming | Planned | Alternative streaming protocol |
| Anthropic-compatible endpoint | Planned | Broader API compatibility |
| Plugin hot-reload | Planned | Dynamic extensibility |
| Multi-region deployment | Planned | Global availability |
| Cost-aware routing | Planned | Cost optimization |
| A/B testing for models | Planned | Model evaluation |

---

## Contributing

We welcome contributions! See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

For feature requests, please open an issue using the [Feature Request template](https://github.com/KUNAL3369/AI-Gateway/issues/new?template=feature_request.yml).

## Feedback

- [GitHub Issues](https://github.com/KUNAL3369/AI-Gateway/issues) — Bug reports and feature requests
- [GitHub Discussions](https://github.com/KUNAL3369/AI-Gateway/discussions) — General discussion and questions
