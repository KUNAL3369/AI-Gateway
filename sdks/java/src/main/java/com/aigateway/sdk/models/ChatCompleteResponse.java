package com.aigateway.sdk.models;

import java.util.List;

public record ChatCompleteResponse(
    String id,
    String object,
    long created,
    String model,
    List<ChatChoice> choices,
    Usage usage
) {
    public record ChatChoice(
        int index,
        ChatMessage message,
        String finishReason
    ) {}

    public record ChatMessage(String role, String content) {}
    public record Usage(int promptTokens, int completionTokens, int totalTokens) {}
}
