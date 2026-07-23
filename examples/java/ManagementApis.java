/**
 * Java SDK Example: Management APIs
 *
 * Demonstrates provider, account, and API key management.
 *
 * Usage:
 *   javac -cp sdks/java/src/main/java examples/java/ManagementApis.java
 *   java -cp .:sdks/java/src/main/java examples.java.ManagementApis
 */

package examples.java;

import com.aigateway.sdk.AIGatewayClient;
import com.aigateway.sdk.models.ManagementTypes.*;

public class ManagementApis {
    public static void main(String[] args) throws Exception {
        // Create client
        String baseUrl = System.getenv("AIGATEWAY_URL");
        if (baseUrl == null) {
            baseUrl = "http://localhost:8787";
        }
        String apiKey = System.getenv("AIGATEWAY_API_KEY");

        AIGatewayClient client = AIGatewayClient.builder()
            .baseUrl(baseUrl)
            .apiKey(apiKey)
            .build();

        // Provider Management
        System.out.println("=== Provider Management ===\n");

        ProviderListResponse providers = client.providers().list();
        System.out.println("Total providers: " + providers.total());
        for (ProviderInfo provider : providers.providers()) {
            String status = provider.enabled() ? "enabled" : "disabled";
            System.out.printf("- %s: %s (%s)%n", provider.id(), provider.type(), status);
        }
        System.out.println();

        // Account Management
        System.out.println("=== Account Management ===\n");

        AccountListResponse accounts = client.accounts().list();
        System.out.println("Total accounts: " + accounts.total());
        for (AccountInfo account : accounts.accounts()) {
            String status = account.enabled() ? "enabled" : "disabled";
            System.out.printf("- %s: provider=%s (%s)%n", account.id(), account.providerId(), status);
        }
        System.out.println();

        // API Key Management
        System.out.println("=== API Key Management ===\n");

        ApiKeyListResponse keys = client.apiKeys().list();
        System.out.println("Total API keys: " + keys.total());
        for (ApiKeyInfo key : keys.keys()) {
            System.out.printf("- %s: %s (%s)%n", key.id(), key.name(), key.keyType());
        }
        System.out.println();

        // Create a new API key
        System.out.println("Creating new API key...");
        ApiKeyCreateResponse newKey = client.apiKeys().create("test-key");
        System.out.println("Created: " + newKey.id());
        System.out.println("Key: " + newKey.key());
        System.out.println("⚠️  Store this key securely - it will not be shown again\n");

        // Health Check
        System.out.println("=== Health Check ===\n");

        HealthStatus health = client.health().health();
        System.out.println("Healthy: " + health.healthy());
        System.out.println("Version: " + health.version());
        System.out.println("Uptime: " + health.uptime());
        System.out.println();

        // Metrics
        System.out.println("=== Metrics ===\n");

        GatewayMetrics metrics = client.metrics().get();
        if (metrics.requests() != null) {
            System.out.println("Total requests: " + metrics.requests().total());
            System.out.println("Success: " + metrics.requests().success());
            System.out.println("Errors: " + metrics.requests().errors());
        }
        if (metrics.latency() != null) {
            System.out.printf("P50 latency: %.2f ms%n", metrics.latency().p50());
            System.out.printf("P95 latency: %.2f ms%n", metrics.latency().p95());
            System.out.printf("P99 latency: %.2f ms%n", metrics.latency().p99());
        }
        System.out.println();

        // Audit Log
        System.out.println("=== Audit Log ===\n");

        AuditListResponse audit = client.audit().list(50, null);
        System.out.println("Recent entries: " + audit.entries().size());
        for (int i = 0; i < Math.min(5, audit.entries().size()); i++) {
            AuditEntry entry = audit.entries().get(i);
            System.out.printf("- %s: %s on %s (%s)%n",
                entry.timestamp(), entry.action(), entry.resource(), entry.result());
        }
    }
}
