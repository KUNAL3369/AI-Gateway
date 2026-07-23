package com.aigateway.sdk;

import com.aigateway.sdk.models.ManagementTypes.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.http.HttpResponse;

/**
 * Health check client for the AIGateway Java SDK.
 */
public class HealthClient {
    private final AIGatewayClient client;
    private final ObjectMapper mapper = new ObjectMapper();

    HealthClient(AIGatewayClient client) { this.client = client; }

    public HealthStatus health() throws Exception {
        HttpResponse<String> response = client.get("/healthz");
        return mapper.readValue(response.body(), HealthStatus.class);
    }

    public boolean ready() {
        try {
            HttpResponse<String> response = client.get("/readyz");
            return response.statusCode() == 200;
        } catch (Exception e) {
            return false;
        }
    }
}
