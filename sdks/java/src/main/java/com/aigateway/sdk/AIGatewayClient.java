package com.aigateway.sdk;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.concurrent.CompletableFuture;

/**
 * First-party Java SDK for AIGateway.
 *
 * Provides synchronous and asynchronous access to the AIGateway API,
 * including chat completions, embeddings, model listing, and management.
 *
 * <pre>{@code
 * AIGatewayClient client = AIGatewayClient.builder()
 *     .baseUrl("http://localhost:8787")
 *     .apiKey("your-api-key")
 *     .build();
 *
 * // Chat completion
 * ChatCompleteResponse response = client.chat().complete(
 *     ChatCompleteRequest.builder()
 *         .model("gpt-4")
 *         .addMessage("user", "Hello, world!")
 *         .build()
 * );
 *
 * // List providers
 * ProviderListResponse providers = client.providers().list();
 * }</pre>
 */
public class AIGatewayClient {
    private final String baseUrl;
    private final String apiKey;
    private final Duration timeout;
    private final int maxRetries;
    private final HttpClient httpClient;

    private final ChatClient chatClient;
    private final ProviderClient providerClient;
    private final AccountClient accountClient;
    private final ApiKeyClient apiKeyClient;
    private final MetricsClient metricsClient;
    private final HealthClient healthClient;
    private final PluginClient pluginClient;
    private final TenantClient tenantClient;
    private final AuditClient auditClient;

    private AIGatewayClient(Builder builder) {
        this.baseUrl = builder.baseUrl.endsWith("/")
            ? builder.baseUrl.substring(0, builder.baseUrl.length() - 1)
            : builder.baseUrl;
        this.apiKey = builder.apiKey;
        this.timeout = Duration.ofMillis(builder.timeoutMs);
        this.maxRetries = builder.maxRetries;
        this.httpClient = HttpClient.newBuilder()
            .connectTimeout(this.timeout)
            .build();

        this.chatClient = new ChatClient(this);
        this.providerClient = new ProviderClient(this);
        this.accountClient = new AccountClient(this);
        this.apiKeyClient = new ApiKeyClient(this);
        this.metricsClient = new MetricsClient(this);
        this.healthClient = new HealthClient(this);
        this.pluginClient = new PluginClient(this);
        this.tenantClient = new TenantClient(this);
        this.auditClient = new AuditClient(this);
    }

    public static Builder builder() {
        return new Builder();
    }

    public ChatClient chat() { return chatClient; }
    public ProviderClient providers() { return providerClient; }
    public AccountClient accounts() { return accountClient; }
    public ApiKeyClient apiKeys() { return apiKeyClient; }
    public MetricsClient metrics() { return metricsClient; }
    public HealthClient health() { return healthClient; }
    public PluginClient plugins() { return pluginClient; }
    public TenantClient tenants() { return tenantClient; }
    public AuditClient audit() { return auditClient; }

    // -------------------------------------------------------------------------
    // Internal HTTP methods
    // -------------------------------------------------------------------------

    HttpResponse<String> get(String path) throws Exception {
        return send("GET", path, null);
    }

    HttpResponse<String> post(String path, String body) throws Exception {
        return send("POST", path, body);
    }

    HttpResponse<String> delete(String path) throws Exception {
        return send("DELETE", path, null);
    }

    private HttpResponse<String> send(String method, String path, String body) throws Exception {
        HttpRequest.Builder requestBuilder = HttpRequest.newBuilder()
            .uri(URI.create(baseUrl + path))
            .timeout(timeout)
            .header("Content-Type", "application/json");

        if (apiKey != null && !apiKey.isEmpty()) {
            requestBuilder.header("Authorization", "Bearer " + apiKey);
        }

        switch (method) {
            case "GET" -> requestBuilder.GET();
            case "POST" -> requestBuilder.POST(
                body != null ? HttpRequest.BodyPublishers.ofString(body) : HttpRequest.BodyPublishers.noBody()
            );
            case "DELETE" -> requestBuilder.DELETE();
            default -> throw new IllegalArgumentException("Unsupported method: " + method);
        }

        return httpClient.send(requestBuilder.build(), HttpResponse.BodyHandlers.ofString());
    }

    String getBaseUrl() { return baseUrl; }
    int getMaxRetries() { return maxRetries; }
    Duration getTimeout() { return timeout; }

    // -------------------------------------------------------------------------
    // Builder
    // -------------------------------------------------------------------------

    public static class Builder {
        private String baseUrl = "http://localhost:8787";
        private String apiKey;
        private long timeoutMs = 30_000;
        private int maxRetries = 3;

        public Builder baseUrl(String baseUrl) { this.baseUrl = baseUrl; return this; }
        public Builder apiKey(String apiKey) { this.apiKey = apiKey; return this; }
        public Builder timeoutMs(long timeoutMs) { this.timeoutMs = timeoutMs; return this; }
        public Builder maxRetries(int maxRetries) { this.maxRetries = maxRetries; return this; }

        public AIGatewayClient build() {
            return new AIGatewayClient(this);
        }
    }
}
