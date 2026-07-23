package com.aigateway.sdk;

import com.aigateway.sdk.models.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.http.HttpResponse;

/**
 * Chat completion client for the AIGateway Java SDK.
 */
public class ChatClient {
    private final AIGatewayClient client;
    private final ObjectMapper mapper = new ObjectMapper();

    ChatClient(AIGatewayClient client) {
        this.client = client;
    }

    public ChatCompleteResponse complete(ChatCompleteRequest request) throws Exception {
        String body = mapper.writeValueAsString(request);
        HttpResponse<String> response = client.post("/v1/chat/completions", body);
        return mapper.readValue(response.body(), ChatCompleteResponse.class);
    }

    public ModelListResponse listModels() throws Exception {
        HttpResponse<String> response = client.get("/v1/models");
        return mapper.readValue(response.body(), ModelListResponse.class);
    }
}
