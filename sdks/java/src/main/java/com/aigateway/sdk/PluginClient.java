package com.aigateway.sdk;

import com.aigateway.sdk.models.ManagementTypes.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.http.HttpResponse;

/**
 * Plugin management client for the AIGateway Java SDK.
 */
public class PluginClient {
    private final AIGatewayClient client;
    private final ObjectMapper mapper = new ObjectMapper();

    PluginClient(AIGatewayClient client) { this.client = client; }

    public PluginListResponse list() throws Exception {
        HttpResponse<String> response = client.get("/plugins");
        return mapper.readValue(response.body(), PluginListResponse.class);
    }

    public PluginInfo get(String id) throws Exception {
        HttpResponse<String> response = client.get("/plugins/" + id);
        return mapper.readValue(response.body(), PluginInfo.class);
    }

    public void reload(String id) throws Exception {
        client.post("/plugins/" + id + "/reload", null);
    }

    public void remove(String id) throws Exception {
        client.delete("/plugins/" + id);
    }
}
