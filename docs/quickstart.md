# Quick Start

Get AIGateway running in under 5 minutes.

## Prerequisites

- Node.js >= 22
- An API key from at least one provider (OpenAI, Anthropic, Google, etc.)

## 1. Install

```bash
git clone https://github.com/aigateway/aigateway.git
cd aigateway
npm install
```

## 2. Configure

Create `gateway.config.json` in your project root:

```json
{
  "server": {
    "host": "127.0.0.1",
    "port": 8787
  },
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
  ],
  "aliases": {},
  "affinity": {}
}
```

## 3. Start

```bash
export OPENAI_API_KEY="sk-..."
npm run build
node apps/gateway/dist/main.js start --config gateway.config.json
```

You should see:

```
AIGateway running on http://127.0.0.1:8787
```

## 4. Verify it works

```bash
curl http://localhost:8787/health
# => { "status": "ok", "timestamp": "..." }

curl http://localhost:8787/v1/models
# => { "object": "list", "data": [...] }
```

## 5. Send a chat completion request

```bash
curl http://localhost:8787/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gpt-4",
    "messages": [{"role": "user", "content": "Hello!"}],
    "stream": false
  }'
```

## 6. Stream responses

```bash
curl http://localhost:8787/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gpt-4",
    "messages": [{"role": "user", "content": "Tell me a story"}],
    "stream": true
  }'
```

## 7. Point your coding assistant at AIGateway

Point your OpenAI-compatible client at the gateway:

```
Base URL: http://localhost:8787/v1
```

For example, in VS Code with a Copilot-compatible extension, set:

```
OPENAI_BASE_URL=http://localhost:8787/v1
```

## What's Next?

- [Configuration Reference](./configuration.md) -- All config options
- [Provider Setup](./providers.md) -- Per-provider setup (OpenAI, Anthropic, Google, etc.)
- [Routing Guide](./routing.md) -- Fallback chains, load balancing, model aliases
- [Security Guide](./security.md) -- Auth, API keys, JWT, rate limits
- [Deployment Guide](./deployment.md) -- Docker, Kubernetes, production checklist
- [CLI Reference](./architecture.md#cli-commands) -- All CLI commands
