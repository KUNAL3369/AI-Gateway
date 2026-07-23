package com.aigateway.sdk;

import com.aigateway.sdk.models.ManagementTypes.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.http.HttpResponse;

/**
 * API key management client for the AIGateway Java SDK.
 */
public class ApiKeyClient {
    private final AIGatewayClient client;
    private final ObjectMapper mapper = new ObjectMapper();

    ApiKeyClient(AIGatewayClient client) { this.client = client; }

    public ApiKeyListResponse list() throws Exception {
        HttpResponse<String> response = client.get("/api-keys");
        return mapper.readValue(response.body(), ApiKeyListResponse.class);
    }

    public ApiKeyCreateResponse create(String name) throws Exception {
        String body = mapper.writeValueAsString(java.util.Map.of("name", name));
        HttpResponse<String> response = client.post("/api-keys", body);
        return mapper.readValue(response.body(), ApiKeyCreateResponse.class);
    }

    public void revoke(String id) throws Exception {
        client.post("/api-keys/" + id + "/revoke", null);
    }
}
