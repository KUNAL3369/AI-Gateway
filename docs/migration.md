# Migration Guide

This guide helps you migrate from direct provider API usage or other gateway solutions to AIGateway.

## Migrating from Direct OpenAI API

### Before (Direct API)

```python
import openai

client = openai.OpenAI(api_key="sk-...")

response = client.chat.completions.create(
    model="gpt-4",
    messages=[{"role": "user", "content": "Hello!"}]
)
```

### After (AIGateway)

```python
import openai

# Point the client at AIGateway
client = openai.OpenAI(
    api_key="your-aigateway-key",       # Gateway auth key
    base_url="http://localhost:8787/v1"  # AIGateway endpoint
)

# Everything else stays the same
response = client.chat.completions.create(
    model="gpt-4",  # Can be an alias that routes to any provider
    messages=[{"role": "user", "content": "Hello!"}]
)
```

### Key Differences

| Aspect | Direct OpenAI | AIGateway |
|---|---|---|
| `base_url` | `https://api.openai.com/v1` | `http://localhost:8787/v1` |
| `api_key` | OpenAI API key | AIGateway API key |
| Model names | Must match OpenAI exactly | Can be aliases |
| Provider | Always OpenAI | Any configured provider |
| Rate limiting | Per OpenAI account | Per-key, per-workspace |
| Failover | None | Automatic retry + circuit breaker |

---

## Migrating from Direct Anthropic API

### Before (Direct API)

```python
import anthropic

client = anthropic.Anthropic(api_key="sk-ant-...")

message = client.messages.create(
    model="claude-sonnet-5-20250601",
    messages=[{"role": "user", "content": "Hello!"}]
)
```

### After (AIGateway)

```python
import openai  # Use OpenAI client, not Anthropic client

# Point at AIGateway (which normalizes to OpenAI format)
client = openai.OpenAI(
    api_key="your-aigateway-key",
    base_url="http://localhost:8787/v1"
)

# Use the Anthropic model ID or a mapped alias
response = client.chat.completions.create(
    model="claude-sonnet-5-20250601",  # or alias "claude"
    messages=[{"role": "user", "content": "Hello!"}]
)
```

### Important Notes

- AIGateway normalizes all providers to the OpenAI API format
- You use the **OpenAI client library**, not the Anthropic client
- Model IDs must match what the provider expects, or use an alias
- The `x-api-key` header for Anthropic is handled internally by AIGateway

---

## Migrating from LiteLLM

### Key Differences

| Feature | LiteLLM | AIGateway |
|---|---|---|
| Language | Python | TypeScript (Node.js) |
| Configuration | YAML / code | JSON file |
| Provider support | 100+ providers | 7 core providers + generic |
| Routing | Basic | Advanced (6 strategies, adaptive) |
| Circuit breaker | No | Yes (per-account) |
| Retry engine | Basic | Advanced (4 backoff strategies) |
| Security | Basic auth | Full RBAC, JWT, OAuth2, SSO |
| Multi-tenancy | Limited | Full tenant/workspace isolation |
| Rate limiting | Basic | Sliding window, token bucket, Redis |
| Audit logging | No | Full audit trail |

### Migration Steps

1. **Export your LiteLLM config** and identify providers/accounts
2. **Convert to AIGateway format** (see [Configuration Reference](./configuration.md))
3. **Map model aliases** from LiteLLM to AIGateway aliases
4. **Update client base URLs** to point at AIGateway
5. **Configure security** if using LiteLLM's auth

### Config Mapping

**LiteLLM:**

```yaml
model_list:
  - model_name: gpt-4
    litellm_params:
      model: openai/gpt-4-turbo
      api_key: os.environ/OPENAI_API_KEY
  - model_name: claude
    litellm_params:
      model: anthropic/claude-sonnet-5-20250601
      api_key: os.environ/ANTHROPIC_API_KEY
```

**AIGateway:**

```json
{
  "providers": {
    "openai": { "type": "openai", "enabled": true },
    "anthropic": { "type": "anthropic", "enabled": true }
  },
  "accounts": [
    {
      "id": "openai-1",
      "providerId": "openai",
      "label": "OpenAI",
      "apiKeyRef": "${OPENAI_API_KEY}",
      "priority": 1,
      "weight": 1,
      "enabled": true,
      "status": "ACTIVE"
    },
    {
      "id": "anthropic-1",
      "providerId": "anthropic",
      "label": "Anthropic",
      "apiKeyRef": "${ANTHROPIC_API_KEY}",
      "priority": 1,
      "weight": 1,
      "enabled": true,
      "status": "ACTIVE"
    }
  ],
  "aliases": {
    "gpt-4": {
      "name": "gpt-4",
      "routes": [{ "providerId": "openai", "model": "gpt-4-turbo" }]
    },
    "claude": {
      "name": "claude",
      "routes": [{ "providerId": "anthropic", "model": "claude-sonnet-5-20250601" }]
    }
  }
}
```

---

## Migrating from Other Gateways

### General Migration Steps

1. **Inventory your current setup:**
   - Which providers and models are you using?
   - What routing rules exist?
   - What rate limits are configured?
   - What security/auth is in place?

2. **Create the AIGateway config:**
   - Map providers to AIGateway provider types
   - Create accounts for each API key
   - Set up model aliases
   - Configure routing strategy

3. **Update clients:**
   - Change `base_url` / `OPENAI_BASE_URL` to AIGateway
   - Update API keys to AIGateway keys (if using gateway auth)

4. **Test:**
   - Verify each model works through the gateway
   - Test failover by disabling a provider
   - Verify rate limiting works as expected

5. **Deploy:**
   - Start AIGateway alongside existing gateway
   - Gradually shift traffic
   - Monitor metrics and logs
   - Decommission old gateway

---

## Common Gotchas

### Model ID Mismatch

Each provider has different model IDs. AIGateway does not automatically translate between them.

```json
// WRONG: This won't work
{ "model": "gpt-4" }  // Sent to Anthropic → error

// RIGHT: Use aliases or correct model IDs
{
  "aliases": {
    "gpt-4": {
      "name": "gpt-4",
      "routes": [
        { "providerId": "openai", "model": "gpt-4-turbo" }
      ]
    }
  }
}
```

### Anthropic Message Format

AIGateway normalizes Anthropic's Messages API to OpenAI format. If you're sending raw Anthropic-format requests, they need to be converted.

### Embeddings Not Supported by All Providers

Not all providers support embeddings:

| Provider | Embeddings |
|---|---|
| OpenAI | Yes |
| Anthropic | No |
| Google | Yes |
| OpenRouter | No |
| DeepSeek | Yes |
| Mistral | Yes |

Route embedding requests to providers that support them.

### Streaming Differences

AIGateway normalizes SSE streaming across providers, but there may be subtle differences:

- OpenAI: Standard SSE format
- Anthropic: Uses Messages API streaming (normalized internally)
- Google: Uses `streamGenerateContent` (normalized internally)

### API Key Format

AIGateway uses its own API key format. The original provider API keys are stored in the config and used internally.

```json
{
  "accounts": [
    {
      "apiKeyRef": "${OPENAI_API_KEY}"  // Original key, referenced by env var
    }
  ]
}
```

---

## Rollback Plan

If something goes wrong:

1. **Change client base URLs** back to direct provider endpoints
2. **Restart your application** (or hot-reload if supported)
3. **No data loss** -- AIGateway is stateless (no persistent data)

AIGateway can run alongside your existing setup for gradual migration.

---

## Next Steps

- [Quick Start](./quickstart.md) -- Get running in 5 minutes
- [Configuration Reference](./configuration.md) -- All config options
- [Providers](./providers.md) -- Per-provider details
- [Security Guide](./security.md) -- Security configuration
