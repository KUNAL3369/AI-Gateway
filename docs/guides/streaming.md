# Streaming Guide

> Real-time token-by-token responses via Server-Sent Events (SSE).

---

## Overview

AIGateway supports SSE streaming for chat completions. When `stream: true` is set, the response is delivered as a stream of Server-Sent Events (SSE), allowing real-time token display.

## How Streaming Works

### Request Flow

```
Client → AIGateway → Provider (OpenAI/Anthropic/etc.)
  ↓                    ↓
  POST /v1/chat/      SSE stream from
  completions          provider
  { stream: true }
  ↓                    ↓
  SSE stream ←────── Direct passthrough
  (zero buffering)     (no intermediate buffer)
```

AIGateway uses **streaming passthrough** — provider SSE chunks are forwarded directly to the client without buffering. This provides:

- **Lower latency** — Tokens appear as soon as the provider generates them
- **Lower memory** — No intermediate buffer allocation
- **Better reliability** — Errors are forwarded immediately

## Making Streaming Requests

### HTTP Request

```bash
curl -X POST http://localhost:8787/v1/chat/completions \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer your-api-key" \
  -d '{
    "model": "gpt-4",
    "messages": [
      { "role": "user", "content": "Tell me a short story" }
    ],
    "stream": true
  }'
```

### Response Format

The response is a Server-Sent Events stream with `Content-Type: text/event-stream`:

```
data: {"id":"chatcmpl-abc123","object":"chat.completion.chunk","created":1690000000,"model":"gpt-4","choices":[{"index":0,"delta":{"role":"assistant","content":""},"finish_reason":null}]}

data: {"id":"chatcmpl-abc123","object":"chat.completion.chunk","created":1690000000,"model":"gpt-4","choices":[{"index":0,"delta":{"content":"Once"},"finish_reason":null}]}

data: {"id":"chatcmpl-abc123","object":"chat.completion.chunk","created":1690000000,"model":"gpt-4","choices":[{"index":0,"delta":{"content":" upon"},"finish_reason":null}]}

data: {"id":"chatcmpl-abc123","object":"chat.completion.chunk","created":1690000000,"model":"gpt-4","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}

data: [DONE]
```

### SSE Line Format

Each line follows the SSE specification:

- **Data lines**: `data: {json}\n\n`
- **Keepalive**: `: keepalive {timestamp}\n\n` (every 15 seconds)
- **End marker**: `data: [DONE]\n\n`

### Chunk Structure

Each data line contains a JSON object:

```json
{
  "id": "chatcmpl-abc123",
  "object": "chat.completion.chunk",
  "created": 1690000000,
  "model": "gpt-4",
  "choices": [
    {
      "index": 0,
      "delta": {
        "role": "assistant",  // Only in first chunk
        "content": "Once"     // Token content
      },
      "finish_reason": null   // "stop" when complete
    }
  ]
}
```

## SDK Streaming Examples

### TypeScript

```typescript
import { AIGatewayClient } from '@aigateway/sdk';

const client = new AIGatewayClient('http://localhost:8787');

// Non-streaming
const response = await client.chat.complete({
  model: 'gpt-4',
  messages: [{ role: 'user', content: 'Hello' }],
  stream: false
});

console.log(response.choices[0].message.content);
```

### Python

```python
from aigateway_client import AIGatewayClient

client = AIGatewayClient(base_url='http://localhost:8787')

# Non-streaming
response = client.complete(
    model='gpt-4',
    messages=[{'role': 'user', 'content': 'Hello'}],
    stream=False
)
print(response['choices'][0]['message']['content'])
```

### Go

```go
package main

import (
    "fmt"
    sdk "github.com/aigateway/go-sdk"
)

func main() {
    client := sdk.NewClient("http://localhost:8787", "")

    // Non-streaming
    resp, _ := client.ChatCompletion(sdk.ChatRequest{
        Model: "gpt-4",
        Messages: []sdk.Message{
            {Role: "user", Content: "Hello"},
        },
        Stream: false,
    })
    fmt.Println(resp.Choices[0].Message.Content)
}
```

### Java

```java
import com.aigateway.sdk.AIGatewayClient;
import com.aigateway.sdk.models.ChatCompleteRequest;

AIGatewayClient client = AIGatewayClient.builder()
    .baseUrl("http://localhost:8787")
    .build();

// Non-streaming
ChatCompleteRequest request = ChatCompleteRequest.builder()
    .model("gpt-4")
    .addMessage("user", "Hello")
    .stream(false)
    .build();

var response = client.chat().complete(request);
System.out.println(response.choices().get(0).message().content());
```

### .NET

```csharp
using AIGateway;

var client = new AIGatewayClient("http://localhost:8787");

// Non-streaming
var response = await client.Chat.CompleteAsync(new ChatCompleteRequest
{
    Model = "gpt-4",
    Messages = [new ChatMessage("user", "Hello")],
    Stream = false
});

Console.WriteLine(response.Choices[0].Message.Content);
```

## Performance

### Streaming Passthrough

AIGateway uses direct SSE passthrough:

- **Zero buffering** — Provider chunks are forwarded immediately
- **Memory efficient** — No intermediate buffer allocation
- **Low latency** — Tokens appear as soon as the provider generates them

### Benchmarks

From PR-024 performance testing:

| Metric | Non-Streaming | Streaming |
|--------|---------------|-----------|
| Time-to-first-byte | 245ms | 180ms |
| Throughput | 1,200 req/s | 800 req/s |
| Memory per request | 2.1KB | 1.4KB |

### Connection Pooling

AIGateway maintains persistent connections to providers:

```yaml
pool:
  maxConnections: 128
  keepAliveTimeoutMs: 30000
  connectTimeoutMs: 5000
```

## Error Handling

### Provider Errors

If the provider returns an error mid-stream:

```
data: {"error":{"message":"Rate limit exceeded","code":"rate_limit_exceeded"}}

data: [DONE]
```

### Client Disconnect

If the client disconnects mid-stream:

1. AIGateway detects the disconnect
2. Provider connection is cleaned up
3. No partial data is buffered

### Timeout

Stream timeout is configurable:

```yaml
streaming:
  timeoutMs: 60000  # 60 second timeout
```

## Best Practices

1. **Use streaming for UI** — Better user experience with token-by-token display
2. **Use non-streaming for batch** — Lower overhead for bulk processing
3. **Handle `[DONE]` marker** — Always check for the end-of-stream marker
4. **Implement reconnection** — Handle network interruptions gracefully
5. **Set appropriate timeouts** — Match timeout to expected response length
6. **Monitor stream health** — Track TTFB and total stream duration

## Troubleshooting

### Stream stops mid-response

```bash
# Check provider health
curl http://localhost:8787/api/health

# Check rate limits
curl http://localhost:8787/api/metrics/summary
```

### High latency

```bash
# Check connection pooling
curl http://localhost:8787/metrics | grep pool

# Check provider latency
curl http://localhost:8787/api/metrics/summary
```

### Memory issues

```bash
# Check memory usage
curl http://localhost:8787/api/health

# Response shows memory:
{
  "memory": {
    "heapUsed": 45,
    "heapTotal": 68,
    "rss": 120
  }
}
```

## Next Steps

- **[Configuration Guide](./configuration.md)** — Stream timeout and pool settings
- **[API Reference](../api-reference.md)** — Complete API documentation
- **[Performance Runbook](../performance-runbook.md)** — Benchmarking and profiling
