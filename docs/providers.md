# Provider Setup Guide

AIGateway supports 7 provider adapters. Each adapts a provider's native API to the OpenAI-compatible surface that the gateway exposes.

## Provider Types at a Glance

| Type | Provider | Auth Method | Chat Endpoint | Embeddings | Native Format |
|---|---|---|---|---|---|
| `openai` | OpenAI | Bearer token | `/v1/chat/completions` | Yes | OpenAI |
| `anthropic` | Anthropic | `x-api-key` header | `/v1/messages` | No | Messages API |
| `google` | Google Gemini | API key query param | `:generateContent` | Yes | Gemini |
| `openrouter` | OpenRouter | Bearer token | `/v1/chat/completions` | No | OpenAI |
| `deepseek` | DeepSeek | Bearer token | `/v1/chat/completions` | Yes | OpenAI-compatible |
| `mistral` | Mistral AI | Bearer token | `/v1/chat/completions` | Yes | OpenAI-compatible |
| `generic-openai` | Any OpenAI-compatible | Bearer token | `/chat/completions` | Configurable | OpenAI-compatible |

---

## OpenAI

The native OpenAI adapter uses the OpenAI REST API directly.

### Configuration

```json
{
  "providers": {
    "openai": {
      "type": "openai",
      "enabled": true
    }
  },
  "accounts": [
    {
      "id": "openai-1",
      "providerId": "openai",
      "label": "Primary OpenAI",
      "apiKeyRef": "${OPENAI_API_KEY}",
      "priority": 1,
      "weight": 1,
      "enabled": true,
      "status": "ACTIVE"
    }
  ]
}
```

### Environment Variables

| Variable | Description |
|---|---|
| `OPENAI_API_KEY` | Your OpenAI API key |

### Optional: Custom Base URL

For OpenAI-compatible proxies or regional endpoints:

```json
{
  "providers": {
    "openai": {
      "type": "openai",
      "baseUrl": "https://custom-openai-proxy.example.com/v1",
      "enabled": true
    }
  }
}
```

### Model Discovery

- **Dynamic**: Calls `GET /v1/models` to list available models
- **Capability inference**: Models are tagged with capabilities based on ID patterns:
  - `text-embedding-*` -> `embeddings`
  - All others -> `chat`, `streaming`
  - `gpt-4*`, `gpt-3.5*`, `o1*`, `o3*` -> `tools`

### Supported Features

- Chat completions (streaming and non-streaming)
- Embeddings
- Tool/function calling

---

## Anthropic

Uses the Anthropic Messages API. Note: Anthropic uses a different API format internally, but AIGateway normalizes it to OpenAI-compatible.

### Configuration

```json
{
  "providers": {
    "anthropic": {
      "type": "anthropic",
      "enabled": true
    }
  },
  "accounts": [
    {
      "id": "anthropic-1",
      "providerId": "anthropic",
      "label": "Primary Anthropic",
      "apiKeyRef": "${ANTHROPIC_API_KEY}",
      "priority": 1,
      "weight": 1,
      "enabled": true,
      "status": "ACTIVE"
    }
  ]
}
```

### Environment Variables

| Variable | Description |
|---|---|
| `ANTHROPIC_API_KEY` | Your Anthropic API key |

### Optional: Custom Base URL

```json
{
  "providers": {
    "anthropic": {
      "type": "anthropic",
      "baseUrl": "https://api.anthropic.com/v1",
      "enabled": true
    }
  }
}
```

### Model Discovery

- **Dynamic with fallback**: Tries `GET /v1/models` first
- **Static fallback**: If the API call fails, returns a built-in list:
  - `claude-sonnet-5-20250601`
  - `claude-opus-4-8-20250501`
  - `claude-haiku-4-5-20251001`
  - `claude-fable-5-20250701`

### Supported Features

- Chat completions (streaming and non-streaming)
- Tool/function calling
- **Embeddings**: Not supported (throws error)

### Error Classification

| HTTP Status | Error Class | Retryable |
|---|---|---|
| 401 | `AUTH_ERROR` | No |
| 429, 529 | `RATE_LIMIT` | Yes |
| 400, 422 | `CLIENT_ERROR` | No |
| 500, 502, 503 | `TEMPORARY_PROVIDER_ERROR` | Yes |

Note: Anthropic uses HTTP 529 for overloaded status (in addition to 429).

---

## Google Gemini

Uses the Google Generative Language API. Authentication is via API key as a query parameter.

### Configuration

```json
{
  "providers": {
    "google": {
      "type": "google",
      "enabled": true
    }
  },
  "accounts": [
    {
      "id": "google-1",
      "providerId": "google",
      "label": "Primary Google",
      "apiKeyRef": "${GOOGLE_API_KEY}",
      "priority": 1,
      "weight": 1,
      "enabled": true,
      "status": "ACTIVE"
    }
  ]
}
```

### Environment Variables

| Variable | Description |
|---|---|
| `GOOGLE_API_KEY` | Your Google AI Studio API key |

### Optional: Custom Base URL

```json
{
  "providers": {
    "google": {
      "type": "google",
      "baseUrl": "https://generativelanguage.googleapis.com/v1beta",
      "enabled": true
    }
  }
}
```

### Model Discovery

- **Dynamic**: Calls `GET /v1beta/models` and filters to models that support `generateContent`
- **Capability inference**:
  - Models with `embedding` in the name -> `embeddings`
  - All others -> `chat`, `streaming`
  - `gemini-1.5*`, `gemini-2.0*` -> `tools`

### Supported Features

- Chat completions (streaming via `streamGenerateContent`)
- Embeddings
- Tool/function calling (Gemini 1.5+)

---

## OpenRouter

OpenRouter provides access to multiple models through a single API key. It uses an OpenAI-compatible API with additional headers.

### Configuration

```json
{
  "providers": {
    "openrouter": {
      "type": "openrouter",
      "enabled": true
    }
  },
  "accounts": [
    {
      "id": "openrouter-1",
      "providerId": "openrouter",
      "label": "Primary OpenRouter",
      "apiKeyRef": "${OPENROUTER_API_KEY}",
      "priority": 1,
      "weight": 1,
      "enabled": true,
      "status": "ACTIVE"
    }
  ]
}
```

### Environment Variables

| Variable | Description |
|---|---|
| `OPENROUTER_API_KEY` | Your OpenRouter API key |

### Optional: Site Headers

OpenRouter supports optional HTTP-Referer and X-Title headers for ranking:

```json
{
  "providers": {
    "openrouter": {
      "type": "openrouter",
      "enabled": true
    }
  },
  "accounts": [
    {
      "id": "openrouter-1",
      "providerId": "openrouter",
      "label": "Primary OpenRouter",
      "apiKeyRef": "${OPENROUTER_API_KEY}",
      "priority": 1,
      "weight": 1,
      "enabled": true,
      "status": "ACTIVE"
    }
  ]
}
```

Note: Site URL and site name can be configured in provider-specific settings via the `siteUrl` and `siteName` options in the adapter constructor.

### Model Discovery

- **Dynamic**: Calls `GET /v1/models` on OpenRouter's API
- **Capability inference**:
  - Models with `embedding` -> `embeddings`
  - All others -> `chat`, `streaming`
  - Known models (gpt-4, claude, gemini, mistral-large, llama-3) -> `tools`

### Supported Features

- Chat completions (streaming and non-streaming)
- **Embeddings**: Not supported (throws error)

---

## DeepSeek

DeepSeek is accessed via the generic OpenAI-compatible adapter.

### Configuration

```json
{
  "providers": {
    "deepseek": {
      "type": "generic-openai",
      "baseUrl": "https://api.deepseek.com/v1",
      "enabled": true
    }
  },
  "accounts": [
    {
      "id": "deepseek-1",
      "providerId": "deepseek",
      "label": "Primary DeepSeek",
      "apiKeyRef": "${DEEPSEEK_API_KEY}",
      "priority": 1,
      "weight": 1,
      "enabled": true,
      "status": "ACTIVE"
    }
  ]
}
```

### Environment Variables

| Variable | Description |
|---|---|
| `DEEPSEEK_API_KEY` | Your DeepSeek API key |

### Model Discovery

- **Dynamic**: Calls `GET /v1/models` (OpenAI-compatible)
- **Fallback**: Returns empty list if endpoint is unavailable

### Supported Features

- Chat completions
- Embeddings
- Streaming

---

## Mistral AI

Mistral is accessed via the generic OpenAI-compatible adapter.

### Configuration

```json
{
  "providers": {
    "mistral": {
      "type": "generic-openai",
      "baseUrl": "https://api.mistral.ai/v1",
      "enabled": true
    }
  },
  "accounts": [
    {
      "id": "mistral-1",
      "providerId": "mistral",
      "label": "Primary Mistral",
      "apiKeyRef": "${MISTRAL_API_KEY}",
      "priority": 1,
      "weight": 1,
      "enabled": true,
      "status": "ACTIVE"
    }
  ]
}
```

### Environment Variables

| Variable | Description |
|---|---|
| `MISTRAL_API_KEY` | Your Mistral AI API key |

### Model Discovery

- **Dynamic**: Calls `GET /v1/models` (OpenAI-compatible)
- **Fallback**: Returns empty list if endpoint is unavailable

### Supported Features

- Chat completions
- Embeddings
- Streaming

---

## Generic OpenAI-Compatible

Use this adapter for any provider that implements the OpenAI API contract. This is the catch-all adapter.

### Configuration

```json
{
  "providers": {
    "my-provider": {
      "type": "generic-openai",
      "baseUrl": "https://my-provider.example.com/v1",
      "enabled": true
    }
  },
  "accounts": [
    {
      "id": "my-provider-1",
      "providerId": "my-provider",
      "label": "My Custom Provider",
      "apiKeyRef": "${MY_PROVIDER_API_KEY}",
      "priority": 1,
      "weight": 1,
      "enabled": true,
      "status": "ACTIVE"
    }
  ]
}
```

### Required Fields

| Field | Description |
|---|---|
| `type` | Must be `"generic-openai"` |
| `baseUrl` | The provider's OpenAI-compatible base URL (without trailing slash) |

### How It Works

The adapter appends these paths to the base URL:

| Endpoint | Path |
|---|---|
| Chat completions | `POST {baseUrl}/chat/completions` |
| Embeddings | `POST {baseUrl}/embeddings` |
| Model list | `GET {baseUrl}/models` |

All requests use Bearer token authentication via the `Authorization` header.

### Known Compatible Providers

- Together AI (`https://api.together.xyz/v1`)
- Groq (`https://api.groq.com/openai/v1`)
- Perplexity (`https://api.perplexity.ai`)
- vLLM (self-hosted)
- LocalAI (self-hosted)
- Ollama (OpenAI-compatible mode, `http://localhost:11434/v1`)

---

## Provider Testing

Test a provider's connectivity and authentication:

```bash
# CLI
node apps/gateway/dist/main.js provider:test openai --config gateway.config.json

# API (when gateway is running)
curl http://localhost:8787/providers
```

---

## Next Steps

- [Configuration Reference](./configuration.md) -- Full config options
- [Routing Guide](./routing.md) -- How accounts are selected and routed
- [Security Guide](./security.md) -- Protecting API keys and managing access
