package com.aigateway.sdk.models;

import java.util.ArrayList;
import java.util.List;

public class ChatCompleteRequest {
    public final String model;
    public final List<ChatMessage> messages;
    public final Integer maxTokens;
    public final Double temperature;
    public final boolean stream;

    private ChatCompleteRequest(Builder builder) {
        this.model = builder.model;
        this.messages = List.copyOf(builder.messages);
        this.maxTokens = builder.maxTokens;
        this.temperature = builder.temperature;
        this.stream = builder.stream;
    }

    public static Builder builder() { return new Builder(); }

    public static class Builder {
        private String model;
        private final List<ChatMessage> messages = new ArrayList<>();
        private Integer maxTokens;
        private Double temperature;
        private boolean stream;

        public Builder model(String model) { this.model = model; return this; }
        public Builder addMessage(String role, String content) {
            this.messages.add(new ChatMessage(role, content));
            return this;
        }
        public Builder maxTokens(int maxTokens) { this.maxTokens = maxTokens; return this; }
        public Builder temperature(double temperature) { this.temperature = temperature; return this; }
        public Builder stream(boolean stream) { this.stream = stream; return this; }
        public ChatCompleteRequest build() { return new ChatCompleteRequest(this); }
    }

    public record ChatMessage(String role, String content) {}
}
