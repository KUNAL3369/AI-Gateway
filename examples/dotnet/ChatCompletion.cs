/**
 * .NET SDK Example: Chat Completion
 *
 * Demonstrates basic chat completion with the AIGateway .NET SDK.
 *
 * Usage:
 *   dotnet run --project sdks/dotnet/src/AIGateway -- examples/dotnet/ChatCompletion.cs
 */

using AIGateway;

var baseUrl = Environment.GetEnvironmentVariable("AIGATEWAY_URL") ?? "http://localhost:8787";
var apiKey = Environment.GetEnvironmentVariable("AIGATEWAY_API_KEY");

// Create client
using var client = new AIGatewayClient(baseUrl, apiKey);

// Non-streaming chat completion
Console.WriteLine("=== Non-Streaming Chat Completion ===\n");

var response = await client.Chat.CompleteAsync(new ChatCompleteRequest
{
    Model = "gpt-4",
    Messages = [
        new ChatMessage("system", "You are a helpful assistant."),
        new ChatMessage("user", "What is the capital of France?")
    ],
    MaxTokens = 100,
    Temperature = 0.7
});

Console.WriteLine($"Response ID: {response.Id}");
Console.WriteLine($"Model: {response.Model}");
Console.WriteLine($"Content: {response.Choices[0].Message.Content}");
Console.WriteLine($"Tokens: {response.Usage.TotalTokens}");
Console.WriteLine();

// List available models
Console.WriteLine("=== Available Models ===\n");

var models = await client.Chat.ListModelsAsync();
foreach (var model in models.Data)
{
    Console.WriteLine($"- {model.Id} ({model.OwnedBy})");
}
