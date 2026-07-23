using System.Text.Json.Serialization;

namespace AIGateway;

// ---------------------------------------------------------------------------
// Chat Models
// ---------------------------------------------------------------------------

public record ChatMessage(
    [property: JsonPropertyName("role")] string Role,
    [property: JsonPropertyName("content")] string Content
);

public class ChatCompleteRequest
{
    [JsonPropertyName("model")] public string Model { get; set; } = "";
    [JsonPropertyName("messages")] public List<ChatMessage> Messages { get; set; } = [];
    [JsonPropertyName("max_tokens")] public int? MaxTokens { get; set; }
    [JsonPropertyName("temperature")] public double? Temperature { get; set; }
    [JsonPropertyName("stream")] public bool Stream { get; set; }
}

public record ChatCompleteResponse(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("object")] string Object,
    [property: JsonPropertyName("created")] long Created,
    [property: JsonPropertyName("model")] string Model,
    [property: JsonPropertyName("choices")] List<ChatChoice> Choices,
    [property: JsonPropertyName("usage")] Usage Usage
);

public record ChatChoice(
    [property: JsonPropertyName("index")] int Index,
    [property: JsonPropertyName("message")] ChatMessage Message,
    [property: JsonPropertyName("finish_reason")] string? FinishReason
);

public record Usage(
    [property: JsonPropertyName("prompt_tokens")] int PromptTokens,
    [property: JsonPropertyName("completion_tokens")] int CompletionTokens,
    [property: JsonPropertyName("total_tokens")] int TotalTokens
);

public record ModelInfo(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("object")] string Object,
    [property: JsonPropertyName("owned_by")] string OwnedBy
);

public record ModelListResponse(
    [property: JsonPropertyName("object")] string Object,
    [property: JsonPropertyName("data")] List<ModelInfo> Data
);

// ---------------------------------------------------------------------------
// Management Models
// ---------------------------------------------------------------------------

public record ProviderInfo(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("enabled")] bool Enabled,
    [property: JsonPropertyName("baseUrl")] string? BaseUrl,
    [property: JsonPropertyName("models")] List<string>? Models
);

public record ProviderListResponse(
    [property: JsonPropertyName("providers")] List<ProviderInfo> Providers,
    [property: JsonPropertyName("total")] int Total
);

public record AccountInfo(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("providerId")] string ProviderId,
    [property: JsonPropertyName("enabled")] bool Enabled,
    [property: JsonPropertyName("status")] string? Status
);

public record AccountListResponse(
    [property: JsonPropertyName("accounts")] List<AccountInfo> Accounts,
    [property: JsonPropertyName("total")] int Total
);

public record ApiKeyInfo(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("keyType")] string KeyType,
    [property: JsonPropertyName("enabled")] bool Enabled,
    [property: JsonPropertyName("createdAt")] string? CreatedAt
);

public record ApiKeyListResponse(
    [property: JsonPropertyName("keys")] List<ApiKeyInfo> Keys,
    [property: JsonPropertyName("total")] int Total
);

public record ApiKeyCreateResponse(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("key")] string Key
);

public record GatewayMetrics(
    [property: JsonPropertyName("requests")] RequestMetrics? Requests,
    [property: JsonPropertyName("latency")] LatencyMetrics? Latency,
    [property: JsonPropertyName("cache")] CacheMetrics? Cache
);

public record RequestMetrics(
    [property: JsonPropertyName("total")] int Total,
    [property: JsonPropertyName("success")] int Success,
    [property: JsonPropertyName("errors")] int Errors
);

public record LatencyMetrics(
    [property: JsonPropertyName("p50")] double P50,
    [property: JsonPropertyName("p95")] double P95,
    [property: JsonPropertyName("p99")] double P99,
    [property: JsonPropertyName("avg")] double Avg
);

public record CacheMetrics(
    [property: JsonPropertyName("hits")] int Hits,
    [property: JsonPropertyName("misses")] int Misses
);

public record HealthStatus(
    [property: JsonPropertyName("healthy")] bool Healthy,
    [property: JsonPropertyName("version")] string? Version,
    [property: JsonPropertyName("uptime")] string? Uptime
);

public record PluginInfo(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("version")] string Version,
    [property: JsonPropertyName("state")] string State,
    [property: JsonPropertyName("uptime")] long? Uptime,
    [property: JsonPropertyName("lastError")] string? LastError
);

public record PluginListResponse(
    [property: JsonPropertyName("plugins")] List<PluginInfo> Plugins,
    [property: JsonPropertyName("total")] int Total,
    [property: JsonPropertyName("sdkVersion")] string SdkVersion
);

public record TenantInfo(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("enabled")] bool Enabled,
    [property: JsonPropertyName("providers")] List<string>? Providers,
    [property: JsonPropertyName("rateLimit")] string? RateLimit
);

public record TenantListResponse(
    [property: JsonPropertyName("tenants")] List<TenantInfo> Tenants,
    [property: JsonPropertyName("total")] int Total
);

public record AuditEntry(
    [property: JsonPropertyName("timestamp")] string Timestamp,
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("actor")] string Actor,
    [property: JsonPropertyName("action")] string Action,
    [property: JsonPropertyName("resource")] string Resource,
    [property: JsonPropertyName("result")] string Result
);

public record AuditListResponse(
    [property: JsonPropertyName("entries")] List<AuditEntry> Entries,
    [property: JsonPropertyName("total")] int Total
);
