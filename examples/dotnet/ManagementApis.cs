/**
 * .NET SDK Example: Management APIs
 *
 * Demonstrates provider, account, and API key management.
 *
 * Usage:
 *   dotnet run --project sdks/dotnet/src/AIGateway -- examples/dotnet/ManagementApis.cs
 */

using AIGateway;

var baseUrl = Environment.GetEnvironmentVariable("AIGATEWAY_URL") ?? "http://localhost:8787";
var apiKey = Environment.GetEnvironmentVariable("AIGATEWAY_API_KEY");

// Create client
using var client = new AIGatewayClient(baseUrl, apiKey);

// Provider Management
Console.WriteLine("=== Provider Management ===\n");

var providers = await client.Providers.ListAsync();
Console.WriteLine($"Total providers: {providers.Total}");
foreach (var provider in providers.Providers)
{
    var status = provider.Enabled ? "enabled" : "disabled";
    Console.WriteLine($"- {provider.Id}: {provider.Type} ({status})");
}
Console.WriteLine();

// Account Management
Console.WriteLine("=== Account Management ===\n");

var accounts = await client.Accounts.ListAsync();
Console.WriteLine($"Total accounts: {accounts.Total}");
foreach (var account in accounts.Accounts)
{
    var status = account.Enabled ? "enabled" : "disabled";
    Console.WriteLine($"- {account.Id}: provider={account.ProviderId} ({status})");
}
Console.WriteLine();

// API Key Management
Console.WriteLine("=== API Key Management ===\n");

var keys = await client.ApiKeys.ListAsync();
Console.WriteLine($"Total API keys: {keys.Total}");
foreach (var key in keys.Keys)
{
    Console.WriteLine($"- {key.Id}: {key.Name} ({key.KeyType})");
}
Console.WriteLine();

// Create a new API key
Console.WriteLine("Creating new API key...");
var newKey = await client.ApiKeys.CreateAsync("test-key");
Console.WriteLine($"Created: {newKey.Id}");
Console.WriteLine($"Key: {newKey.Key}");
Console.WriteLine("⚠️  Store this key securely - it will not be shown again\n");

// Health Check
Console.WriteLine("=== Health Check ===\n");

var health = await client.Health.HealthAsync();
Console.WriteLine($"Healthy: {health.Healthy}");
Console.WriteLine($"Version: {health.Version}");
Console.WriteLine($"Uptime: {health.Uptime}");
Console.WriteLine();

// Metrics
Console.WriteLine("=== Metrics ===\n");

var metrics = await client.Metrics.GetAsync();
if (metrics.Requests != null)
{
    Console.WriteLine($"Total requests: {metrics.Requests.Total}");
    Console.WriteLine($"Success: {metrics.Requests.Success}");
    Console.WriteLine($"Errors: {metrics.Requests.Errors}");
}
if (metrics.Latency != null)
{
    Console.WriteLine($"P50 latency: {metrics.Latency.P50} ms");
    Console.WriteLine($"P95 latency: {metrics.Latency.P95} ms");
    Console.WriteLine($"P99 latency: {metrics.Latency.P99} ms");
}
Console.WriteLine();

// Audit Log
Console.WriteLine("=== Audit Log ===\n");

var audit = await client.Audit.ListAsync();
Console.WriteLine($"Recent entries: {audit.Entries.Count}");
foreach (var entry in audit.Entries.Take(5))
{
    Console.WriteLine($"- {entry.Timestamp}: {entry.Action} on {entry.Resource} ({entry.Result})");
}
