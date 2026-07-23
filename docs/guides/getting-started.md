# Getting Started with AIGateway

> Go from zero to your first LLM API call in under 5 minutes.

---

## Prerequisites

- **Node.js** 20+ (for the gateway server)
- An API key from at least one LLM provider (OpenAI, Anthropic, Google, etc.)

## 1. Install and Start the Gateway

```bash
# Clone the repository
git clone https://github.com/aigateway/aigateway.git
cd aigateway

# Install dependencies
npm install

# Build the project
npm run build

# Start the gateway (default: http://localhost:8787)
npm start
```

The gateway starts on `http://localhost:8787` by default.

## 2. Verify It's Running

```bash
# Health check
curl http://localhost:8787/health

# Response:
# { "status": "ok", "timestamp": "2026-07-20T12:00:00.000Z" }

# Version info
curl http://localhost:8787/version
```

## 3. Make Your First API Call

The AIGateway API is **OpenAI-compatible** — drop-in replacement for the OpenAI API:

```bash
curl -X POST http://localhost:8787/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gpt-4",
    "messages": [
      { "role": "user", "content": "Hello, world!" }
    ]
  }'
```

**Response:**

```json
{
  "id": "chatcmpl-abc123",
  "object": "chat.completion",
  "created": 1690000000,
  "model": "gpt-4",
  "choices": [
    {
      "index": 0,
      "message": {
        "role": "assistant",
        "content": "Hello! How can I help you today?"
      },
      "finish_reason": "stop"
    }
  ],
  "usage": {
    "prompt_tokens": 12,
    "completion_tokens": 8,
    "total_tokens": 20
  }
}
```

## 4. Use a Client SDK

### TypeScript

```bash
npm install @aigateway/sdk
```

```typescript
import { AIGatewayClient } from '@aigateway/sdk';

const client = new AIGatewayClient('http://localhost:8787');

const response = await client.chat.complete({
  model: 'gpt-4',
  messages: [{ role: 'user', content: 'Hello!' }]
});

console.log(response.choices[0].message.content);
```

### Python

```bash
pip install aigateway-client
```

```python
from aigateway_client import AIGatewayClient

client = AIGatewayClient(base_url='http://localhost:8787')

response = client.complete(
    model='gpt-4',
    messages=[{'role': 'user', 'content': 'Hello!'}]
)
print(response['choices'][0]['message']['content'])
```

### Go

```bash
go get github.com/aigateway/go-sdk
```

```go
package main

import (
    "fmt"
    sdk "github.com/aigateway/go-sdk"
)

func main() {
    client := sdk.NewClient("http://localhost:8787", "")

    resp, _ := client.ChatCompletion(sdk.ChatRequest{
        Model: "gpt-4",
        Messages: []sdk.Message{
            {Role: "user", Content: "Hello!"},
        },
    })
    fmt.Println(resp.Choices[0].Message.Content)
}
```

### Java

```java
import com.aigateway.sdk.AIGatewayClient;
import com.aigateway.sdk.models.ChatCompleteRequest;
import com.aigateway.sdk.models.ChatCompleteResponse;

AIGatewayClient client = AIGatewayClient.builder()
    .baseUrl("http://localhost:8787")
    .build();

ChatCompleteResponse response = client.chat().complete(
    ChatCompleteRequest.builder()
        .model("gpt-4")
        .addMessage("user", "Hello!")
        .build()
);

System.out.println(response.choices().get(0).message().content());
```

### .NET

```bash
dotnet add package AIGateway
```

```csharp
using AIGateway;

var client = new AIGatewayClient("http://localhost:8787");

var response = await client.Chat.CompleteAsync(new ChatCompleteRequest
{
    Model = "gpt-4",
    Messages = [new ChatMessage("user", "Hello!")]
});

Console.WriteLine(response.Choices[0].Message.Content);
```

## 5. Enable Streaming

Set `stream: true` for real-time token-by-token responses:

```bash
curl -X POST http://localhost:8787/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gpt-4",
    "messages": [{ "role": "user", "content": "Tell me a story" }],
    "stream": true
  }'
```

The response is a Server-Sent Events (SSE) stream:

```
data: {"id":"chatcmpl-abc","object":"chat.completion.chunk","model":"gpt-4","choices":[{"index":0,"delta":{"role":"assistant","content":""},"finish_reason":null}]}

data: {"id":"chatcmpl-abc","object":"chat.completion.chunk","model":"gpt-4","choices":[{"index":0,"delta":{"content":"Once"},"finish_reason":null}]}

data: [DONE]
```

## 6. Use the CLI

AIGateway includes a full CLI for managing the gateway:

```bash
# Check gateway status
npx aigateway status

# List providers
npx aigateway providers list

# Create an API key
npx aigateway api-keys create --name "my-key"

# View metrics
npx aigateway metrics

# Check health
npx aigateway health
```

## 7. Configure Providers

Edit `config.yaml` to add your LLM provider credentials:

```yaml
providers:
  openai:
    type: openai
    enabled: true
    apiKey: ${OPENAI_API_KEY}  # Reference env var

  anthropic:
    type: anthropic
    enabled: true
    apiKey: ${ANTHROPIC_API_KEY}

accounts:
  - id: acct-openai-1
    providerId: openai
    enabled: true
    status: active

routing:
  strategy: round-robin
```

Then reload:

```bash
curl -X POST http://localhost:8787/reload
```

## Next Steps

- **[Provider Setup Guide](./provider-setup.md)** — Configure OpenAI, Anthropic, Google, and more
- **[Authentication Guide](./authentication.md)** — Secure your gateway with API keys
- **[Streaming Guide](./streaming.md)** — SSE streaming deep dive
- **[Configuration Guide](./configuration.md)** — Full configuration reference
- **[Multi-Tenancy Guide](./multi-tenancy.md)** — Tenant isolation and routing
- **[API Reference](../api-reference.md)** — Complete API documentation

---

## Troubleshooting

### Gateway won't start

```bash
# Check if port 8787 is in use
lsof -i :8787

# Use a different port
AIGATEWAY_PORT=9090 npm start
```

### Provider returns 401 Unauthorized

```bash
# Verify your API key is set
echo $OPENAI_API_KEY

# Check gateway logs for auth errors
npx aigateway status
```

### No models listed

```bash
# Ensure at least one provider is enabled
npx aigateway providers list

# Enable a provider
npx aigateway providers enable openai
```
