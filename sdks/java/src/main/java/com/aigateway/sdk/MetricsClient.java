package com.aigateway.sdk;

import com.aigateway.sdk.models.ManagementTypes.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.http.HttpResponse;

/**
 * Metrics client for the AIGateway Java SDK.
 */
public class MetricsClient {
    private final AIGatewayClient client;
    private final ObjectMapper mapper = new ObjectMapper();

    MetricsClient(AIGatewayClient client) { this.client = client; }

    public GatewayMetrics get() throws Exception {
        HttpResponse<String> response = client.get("/metrics");
        return mapper.readValue(response.body(), GatewayMetrics.class);
    }
}
