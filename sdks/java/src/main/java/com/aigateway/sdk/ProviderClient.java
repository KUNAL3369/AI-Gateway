package com.aigateway.sdk;

import com.aigateway.sdk.models.ManagementTypes.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.http.HttpResponse;

/**
 * Provider management client for the AIGateway Java SDK.
 */
public class ProviderClient {
    private final AIGatewayClient client;
    private final ObjectMapper mapper = new ObjectMapper();

    ProviderClient(AIGatewayClient client) { this.client = client; }

    public ProviderListResponse list() throws Exception {
        HttpResponse<String> response = client.get("/providers");
        return mapper.readValue(response.body(), ProviderListResponse.class);
    }

    public ProviderInfo get(String id) throws Exception {
        HttpResponse<String> response = client.get("/providers/" + id);
        return mapper.readValue(response.body(), ProviderInfo.class);
    }

    public void enable(String id) throws Exception {
        client.post("/providers/" + id + "/enable", null);
    }

    public void disable(String id) throws Exception {
        client.post("/providers/" + id + "/disable", null);
    }
}
