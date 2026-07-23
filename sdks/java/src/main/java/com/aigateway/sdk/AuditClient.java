package com.aigateway.sdk;

import com.aigateway.sdk.models.ManagementTypes.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.http.HttpResponse;

/**
 * Audit log client for the AIGateway Java SDK.
 */
public class AuditClient {
    private final AIGatewayClient client;
    private final ObjectMapper mapper = new ObjectMapper();

    AuditClient(AIGatewayClient client) { this.client = client; }

    public AuditListResponse list(int limit, String eventType) throws Exception {
        String path = "/audit?limit=" + limit;
        if (eventType != null && !eventType.isEmpty()) {
            path += "&type=" + eventType;
        }
        HttpResponse<String> response = client.get(path);
        return mapper.readValue(response.body(), AuditListResponse.class);
    }

    public AuditListResponse list() throws Exception {
        return list(50, null);
    }
}
