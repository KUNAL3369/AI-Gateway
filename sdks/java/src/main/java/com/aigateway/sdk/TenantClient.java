package com.aigateway.sdk;

import com.aigateway.sdk.models.ManagementTypes.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.http.HttpResponse;

/**
 * Tenant management client for the AIGateway Java SDK.
 */
public class TenantClient {
    private final AIGatewayClient client;
    private final ObjectMapper mapper = new ObjectMapper();

    TenantClient(AIGatewayClient client) { this.client = client; }

    public TenantListResponse list() throws Exception {
        HttpResponse<String> response = client.get("/tenants");
        return mapper.readValue(response.body(), TenantListResponse.class);
    }

    public TenantInfo get(String id) throws Exception {
        HttpResponse<String> response = client.get("/tenants/" + id);
        return mapper.readValue(response.body(), TenantInfo.class);
    }
}
