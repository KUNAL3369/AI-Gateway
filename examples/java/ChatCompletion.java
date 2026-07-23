/**
 * Java SDK Example: Chat Completion
 *
 * Demonstrates basic chat completion with the AIGateway Java SDK.
 *
 * Usage:
 *   javac -cp sdks/java/src/main/java examples/java/ChatCompletion.java
 *   java -cp .:sdks/java/src/main/java examples.java.ChatCompletion
 */

package examples.java;

import com.aigateway.sdk.AIGatewayClient;
import com.aigateway.sdk.models.ChatCompleteRequest;
import com.aigateway.sdk.models.ChatCompleteResponse;

public class ChatCompletion {
    public static void main(String[] args) throws Exception {
        // Create client
        String baseUrl = System.getenv("AIGATEWAY_URL");
        if (baseUrl == null) {
            baseUrl = "http://localhost:8787";
        }
        String apiKey = System.getenv("AIGATEWAY_API_KEY");

        AIGatewayClient client = AIGatewayClient.builder()
            .baseUrl(baseUrl)
            .apiKey(apiKey)
            .build();

        // Non-streaming chat completion
        System.out.println("=== Non-Streaming Chat Completion ===\n");

        ChatCompleteRequest request = ChatCompleteRequest.builder()
            .model("gpt-4")
            .addMessage("system", "You are a helpful assistant.")
            .addMessage("user", "What is the capital of France?")
            .maxTokens(100)
            .temperature(0.7)
            .build();

        ChatCompleteResponse response = client.chat().complete(request);

        System.out.println("Response ID: " + response.id());
        System.out.println("Model: " + response.model());
        System.out.println("Content: " + response.choices().get(0).message().content());
        System.out.println("Tokens: " + response.usage().totalTokens());
        System.out.println();

        // List available models
        System.out.println("=== Available Models ===\n");

        var models = client.chat().listModels();
        for (var model : models.data()) {
            System.out.printf("- %s (%s)%n", model.id(), model.ownedBy());
        }
    }
}
