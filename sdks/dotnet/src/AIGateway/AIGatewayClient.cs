using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace AIGateway;

/// <summary>
/// First-party .NET SDK for AIGateway.
///
/// Provides typed access to the AIGateway API, including chat completions,
/// embeddings, model listing, and all management operations.
///
/// Usage:
/// <code>
/// var client = new AIGatewayClient("http://localhost:8787", "your-api-key");
/// var response = await client.Chat.CompleteAsync(new ChatCompleteRequest
/// {
///     Model = "gpt-4",
///     Messages = [new ChatMessage("user", "Hello, world!")]
/// });
/// </code>
/// </summary>
public class AIGatewayClient : IDisposable
{
    private readonly HttpClient _httpClient;
    private readonly bool _ownsHttpClient;

    public ChatClient Chat { get; }
    public ProviderClient Providers { get; }
    public AccountClient Accounts { get; }
    public ApiKeyClient ApiKeys { get; }
    public MetricsClient Metrics { get; }
    public HealthClient Health { get; }
    public PluginClient Plugins { get; }
    public TenantClient Tenants { get; }
    public AuditClient Audit { get; }

    public AIGatewayClient(string baseUrl, string? apiKey = null, int timeoutMs = 30_000)
    {
        _httpClient = new HttpClient
        {
            BaseAddress = new Uri(baseUrl.TrimEnd('/') + "/"),
            Timeout = TimeSpan.FromMilliseconds(timeoutMs)
        };

        if (!string.IsNullOrEmpty(apiKey))
        {
            _httpClient.DefaultRequestHeaders.Authorization =
                new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", apiKey);
        }

        _ownsHttpClient = true;
        Chat = new ChatClient(_httpClient);
        Providers = new ProviderClient(_httpClient);
        Accounts = new AccountClient(_httpClient);
        ApiKeys = new ApiKeyClient(_httpClient);
        Metrics = new MetricsClient(_httpClient);
        Health = new HealthClient(_httpClient);
        Plugins = new PluginClient(_httpClient);
        Tenants = new TenantClient(_httpClient);
        Audit = new AuditClient(_httpClient);
    }

    public AIGatewayClient(HttpClient httpClient)
    {
        _httpClient = httpClient;
        _ownsHttpClient = false;
        Chat = new ChatClient(_httpClient);
        Providers = new ProviderClient(_httpClient);
        Accounts = new AccountClient(_httpClient);
        ApiKeys = new ApiKeyClient(_httpClient);
        Metrics = new MetricsClient(_httpClient);
        Health = new HealthClient(_httpClient);
        Plugins = new PluginClient(_httpClient);
        Tenants = new TenantClient(_httpClient);
        Audit = new AuditClient(_httpClient);
    }

    public void Dispose()
    {
        if (_ownsHttpClient)
        {
            _httpClient.Dispose();
        }
    }
}
