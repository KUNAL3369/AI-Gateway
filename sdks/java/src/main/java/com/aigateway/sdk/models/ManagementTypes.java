package com.aigateway.sdk.models;

import java.util.List;

/**
 * All management API model types for the AIGateway Java SDK.
 */
public final class ManagementTypes {
    private ManagementTypes() {}

    public record ProviderInfo(String id, String name, String type, boolean enabled, String baseUrl, List<String> models) {}
    public record ProviderListResponse(List<ProviderInfo> providers, int total) {}
    public record AccountInfo(String id, String providerId, boolean enabled, String status) {}
    public record AccountListResponse(List<AccountInfo> accounts, int total) {}
    public record ApiKeyInfo(String id, String name, String keyType, boolean enabled, String createdAt) {}
    public record ApiKeyListResponse(List<ApiKeyInfo> keys, int total) {}
    public record ApiKeyCreateResponse(String id, String key) {}
    public record GatewayMetrics(RequestMetrics requests, LatencyMetrics latency, CacheMetrics cache) {}
    public record RequestMetrics(int total, int success, int errors) {}
    public record LatencyMetrics(double p50, double p95, double p99, double avg) {}
    public record CacheMetrics(int hits, int misses) {}
    public record HealthStatus(boolean healthy, String version, String uptime) {}
    public record PluginInfo(String id, String name, String type, String version, String state, Long uptime, String lastError) {}
    public record PluginListResponse(List<PluginInfo> plugins, int total, String sdkVersion) {}
    public record TenantInfo(String id, String name, boolean enabled, List<String> providers, String rateLimit) {}
    public record TenantListResponse(List<TenantInfo> tenants, int total) {}
    public record AuditEntry(String timestamp, String type, String actor, String action, String resource, String result) {}
    public record AuditListResponse(List<AuditEntry> entries, int total) {}
}
