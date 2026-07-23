using System.Net.Http.Json;
using System.Text.Json;

namespace AIGateway;

/// <summary>Chat completion client.</summary>
public class ChatClient
{
    private readonly HttpClient _http;
    private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNameCaseInsensitive = true };

    internal ChatClient(HttpClient http) { _http = http; }

    public async Task<ChatCompleteResponse> CompleteAsync(ChatCompleteRequest request, CancellationToken ct = default)
    {
        request.Stream = false;
        var response = await _http.PostAsJsonAsync("v1/chat/completions", request, JsonOpts, ct);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<ChatCompleteResponse>(JsonOpts, ct))!;
    }

    public async Task<ModelListResponse> ListModelsAsync(CancellationToken ct = default)
    {
        return (await _http.GetFromJsonAsync<ModelListResponse>("v1/models", JsonOpts, ct))!;
    }
}

/// <summary>Provider management client.</summary>
public class ProviderClient
{
    private readonly HttpClient _http;
    private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNameCaseInsensitive = true };

    internal ProviderClient(HttpClient http) { _http = http; }

    public async Task<ProviderListResponse> ListAsync(CancellationToken ct = default)
        => (await _http.GetFromJsonAsync<ProviderListResponse>("providers", JsonOpts, ct))!;

    public async Task<ProviderInfo> GetAsync(string id, CancellationToken ct = default)
        => (await _http.GetFromJsonAsync<ProviderInfo>($"providers/{id}", JsonOpts, ct))!;

    public async Task EnableAsync(string id, CancellationToken ct = default)
        => (await _http.PostAsync($"providers/{id}/enable", null, ct)).EnsureSuccessStatusCode();

    public async Task DisableAsync(string id, CancellationToken ct = default)
        => (await _http.PostAsync($"providers/{id}/disable", null, ct)).EnsureSuccessStatusCode();
}

/// <summary>Account management client.</summary>
public class AccountClient
{
    private readonly HttpClient _http;
    private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNameCaseInsensitive = true };

    internal AccountClient(HttpClient http) { _http = http; }

    public async Task<AccountListResponse> ListAsync(CancellationToken ct = default)
        => (await _http.GetFromJsonAsync<AccountListResponse>("accounts", JsonOpts, ct))!;

    public async Task<AccountInfo> GetAsync(string id, CancellationToken ct = default)
        => (await _http.GetFromJsonAsync<AccountInfo>($"accounts/{id}", JsonOpts, ct))!;
}

/// <summary>API key management client.</summary>
public class ApiKeyClient
{
    private readonly HttpClient _http;
    private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNameCaseInsensitive = true };

    internal ApiKeyClient(HttpClient http) { _http = http; }

    public async Task<ApiKeyListResponse> ListAsync(CancellationToken ct = default)
        => (await _http.GetFromJsonAsync<ApiKeyListResponse>("api-keys", JsonOpts, ct))!;

    public async Task<ApiKeyCreateResponse> CreateAsync(string name, CancellationToken ct = default)
        => (await (await _http.PostAsJsonAsync("api-keys", new { name }, JsonOpts, ct)).EnsureSuccessStatusCode()
            .Content.ReadFromJsonAsync<ApiKeyCreateResponse>(JsonOpts, ct))!;

    public async Task RevokeAsync(string id, CancellationToken ct = default)
        => (await _http.PostAsync($"api-keys/{id}/revoke", null, ct)).EnsureSuccessStatusCode();
}

/// <summary>Metrics client.</summary>
public class MetricsClient
{
    private readonly HttpClient _http;
    private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNameCaseInsensitive = true };

    internal MetricsClient(HttpClient http) { _http = http; }

    public async Task<GatewayMetrics> GetAsync(CancellationToken ct = default)
        => (await _http.GetFromJsonAsync<GatewayMetrics>("metrics", JsonOpts, ct))!;
}

/// <summary>Health check client.</summary>
public class HealthClient
{
    private readonly HttpClient _http;
    private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNameCaseInsensitive = true };

    internal HealthClient(HttpClient http) { _http = http; }

    public async Task<HealthStatus> HealthAsync(CancellationToken ct = default)
        => (await _http.GetFromJsonAsync<HealthStatus>("healthz", JsonOpts, ct))!;

    public async Task<bool> ReadyAsync(CancellationToken ct = default)
    {
        try
        {
            var response = await _http.GetAsync("readyz", ct);
            return response.IsSuccessStatusCode;
        }
        catch { return false; }
    }
}

/// <summary>Plugin management client.</summary>
public class PluginClient
{
    private readonly HttpClient _http;
    private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNameCaseInsensitive = true };

    internal PluginClient(HttpClient http) { _http = http; }

    public async Task<PluginListResponse> ListAsync(CancellationToken ct = default)
        => (await _http.GetFromJsonAsync<PluginListResponse>("plugins", JsonOpts, ct))!;

    public async Task<PluginInfo> GetAsync(string id, CancellationToken ct = default)
        => (await _http.GetFromJsonAsync<PluginInfo>($"plugins/{id}", JsonOpts, ct))!;

    public async Task ReloadAsync(string id, CancellationToken ct = default)
        => (await _http.PostAsync($"plugins/{id}/reload", null, ct)).EnsureSuccessStatusCode();

    public async Task RemoveAsync(string id, CancellationToken ct = default)
        => (await _http.DeleteAsync($"plugins/{id}", ct)).EnsureSuccessStatusCode();
}

/// <summary>Tenant management client.</summary>
public class TenantClient
{
    private readonly HttpClient _http;
    private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNameCaseInsensitive = true };

    internal TenantClient(HttpClient http) { _http = http; }

    public async Task<TenantListResponse> ListAsync(CancellationToken ct = default)
        => (await _http.GetFromJsonAsync<TenantListResponse>("tenants", JsonOpts, ct))!;

    public async Task<TenantInfo> GetAsync(string id, CancellationToken ct = default)
        => (await _http.GetFromJsonAsync<TenantInfo>($"tenants/{id}", JsonOpts, ct))!;
}

/// <summary>Audit log client.</summary>
public class AuditClient
{
    private readonly HttpClient _http;
    private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNameCaseInsensitive = true };

    internal AuditClient(HttpClient http) { _http = http; }

    public async Task<AuditListResponse> ListAsync(int limit = 50, string? eventType = null, CancellationToken ct = default)
    {
        var path = $"/audit?limit={limit}";
        if (!string.IsNullOrEmpty(eventType)) path += $"&type={eventType}";
        return (await _http.GetFromJsonAsync<AuditListResponse>(path.TrimStart('/'), JsonOpts, ct))!;
    }
}
