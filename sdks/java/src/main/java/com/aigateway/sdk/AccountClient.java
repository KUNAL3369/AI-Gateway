package com.aigateway.sdk;

import com.aigateway.sdk.models.ManagementTypes.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.http.HttpResponse;

/**
 * Account management client for the AIGateway Java SDK.
 */
public class AccountClient {
    private final AIGatewayClient client;
    private final ObjectMapper mapper = new ObjectMapper();

    AccountClient(AIGatewayClient client) { this.client = client; }

    public AccountListResponse list() throws Exception {
        HttpResponse<String> response = client.get("/accounts");
        return mapper.readValue(response.body(), AccountListResponse.class);
    }

    public AccountInfo get(String id) throws Exception {
        HttpResponse<String> response = client.get("/accounts/" + id);
        return mapper.readValue(response.body(), AccountInfo.class);
    }
}
