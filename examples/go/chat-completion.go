// Go SDK Example: Chat Completion
//
// Demonstrates basic chat completion with the AIGateway Go SDK.
//
// Usage:
//   go run examples/go/chat-completion.go

package main

import (
	"fmt"
	"os"

	sdk "github.com/aigateway/go-sdk"
)

func main() {
	// Create client
	baseURL := os.Getenv("AIGATEWAY_URL")
	if baseURL == "" {
		baseURL = "http://localhost:8787"
	}
	apiKey := os.Getenv("AIGATEWAY_API_KEY")

	client := sdk.NewClient(baseURL, apiKey)

	// Non-streaming chat completion
	fmt.Println("=== Non-Streaming Chat Completion ===\n")

	resp, err := client.ChatCompletion(sdk.ChatRequest{
		Model: "gpt-4",
		Messages: []sdk.Message{
			{Role: "system", Content: "You are a helpful assistant."},
			{Role: "user", Content: "What is the capital of France?"},
		},
		MaxTokens:   intPtr(100),
		Temperature: float64Ptr(0.7),
	})
	if err != nil {
		fmt.Printf("Error: %v\n", err)
		return
	}

	fmt.Printf("Response ID: %s\n", resp.ID)
	fmt.Printf("Model: %s\n", resp.Model)
	fmt.Printf("Content: %s\n", resp.Choices[0].Message.Content)
	fmt.Printf("Tokens: %d\n\n", resp.Usage.TotalTokens)

	// List available models
	fmt.Println("=== Available Models ===\n")

	models, err := client.ListModels()
	if err != nil {
		fmt.Printf("Error: %v\n", err)
		return
	}

	for _, model := range models.Data {
		fmt.Printf("- %s (%s)\n", model.ID, model.OwnedBy)
	}
}

func intPtr(i int) *int {
	return &i
}

func float64Ptr(f float64) *float64 {
	return &f
}
