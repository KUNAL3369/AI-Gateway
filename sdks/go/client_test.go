package aigateway

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestNewClient(t *testing.T) {
	t.Run("applies default values when none provided", func(t *testing.T) {
		client := NewClient(ClientOptions{BaseURL: "https://example.com"})

		assert.Equal(t, "https://example.com", client.baseURL)
		assert.Equal(t, "", client.apiKey)
		assert.Equal(t, 30*time.Second, client.timeout)
		assert.Equal(t, 3, client.maxRetries)
	})

	t.Run("trims trailing slash from base URL", func(t *testing.T) {
		client := NewClient(ClientOptions{BaseURL: "https://example.com/"})
		assert.Equal(t, "https://example.com", client.baseURL)
	})

	t.Run("uses custom timeout and retries", func(t *testing.T) {
		client := NewClient(ClientOptions{
			BaseURL:    "https://example.com",
			Timeout:    10,
			MaxRetries: 5,
		})

		assert.Equal(t, 10*time.Second, client.timeout)
		assert.Equal(t, 5, client.maxRetries)
	})
}

func TestChatComplete(t *testing.T) {
	// Arrange
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, "/v1/chat/completions", r.URL.Path)
		assert.Equal(t, http.MethodPost, r.Method)

		// Verify request body
		var req ChatCompleteRequest
		err := json.NewDecoder(r.Body).Decode(&req)
		require.NoError(t, err)
		assert.Equal(t, "gpt-4", req.Model)
		assert.Equal(t, "user", req.Messages[0].Role)
		assert.Equal(t, "Hi", req.Messages[0].Content)
		assert.False(t, req.Stream)

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(ChatCompleteResponse{
			ID:      "chat-1",
			Object:  "chat.completion",
			Created: 1234567890,
			Model:   "gpt-4",
			Choices: []ChatChoice{{
				Index:   0,
				Message: ChatMessage{Role: "assistant", Content: "Hello"},
			}},
			Usage: Usage{PromptTokens: 10, CompletionTokens: 5, TotalTokens: 15},
		})
	}))
	defer server.Close()

	client := NewClient(ClientOptions{BaseURL: server.URL})

	// Act
	resp, err := client.ChatComplete(context.Background(), ChatCompleteRequest{
		Model:    "gpt-4",
		Messages: []ChatMessage{{Role: "user", Content: "Hi"}},
	})

	// Assert
	require.NoError(t, err)
	assert.Equal(t, "chat-1", resp.ID)
	assert.Equal(t, "chat.completion", resp.Object)
	assert.Equal(t, "gpt-4", resp.Model)
	require.Len(t, resp.Choices, 1)
	assert.Equal(t, "Hello", resp.Choices[0].Message.Content)
	assert.Equal(t, 10, resp.Usage.PromptTokens)
	assert.Equal(t, 5, resp.Usage.CompletionTokens)
	assert.Equal(t, 15, resp.Usage.TotalTokens)
}

func TestChatComplete_WithOptions(t *testing.T) {
	// Arrange
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req ChatCompleteRequest
		err := json.NewDecoder(r.Body).Decode(&req)
		require.NoError(t, err)

		require.NotNil(t, req.MaxTokens)
		assert.Equal(t, 100, *req.MaxTokens)
		require.NotNil(t, req.Temperature)
		assert.InDelta(t, 0.7, *req.Temperature, 0.001)

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(ChatCompleteResponse{
			ID:      "chat-2",
			Object:  "chat.completion",
			Created: 1234567890,
			Model:   "gpt-4",
			Choices: []ChatChoice{{
				Index:   0,
				Message: ChatMessage{Role: "assistant", Content: "Response"},
			}},
			Usage: Usage{PromptTokens: 5, CompletionTokens: 3, TotalTokens: 8},
		})
	}))
	defer server.Close()

	client := NewClient(ClientOptions{BaseURL: server.URL})

	maxTokens := 100
	temp := 0.7

	// Act
	resp, err := client.ChatComplete(context.Background(), ChatCompleteRequest{
		Model:       "gpt-4",
		Messages:    []ChatMessage{{Role: "user", Content: "Hello"}},
		MaxTokens:   &maxTokens,
		Temperature: &temp,
	})

	// Assert
	require.NoError(t, err)
	assert.Equal(t, "chat-2", resp.ID)
}

func TestEmbeddings(t *testing.T) {
	// Arrange
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, "/v1/embeddings", r.URL.Path)
		assert.Equal(t, http.MethodPost, r.Method)

		var req EmbeddingRequest
		err := json.NewDecoder(r.Body).Decode(&req)
		require.NoError(t, err)
		assert.Equal(t, "text-embedding-ada-002", req.Model)
		assert.Equal(t, []string{"hello", "world"}, req.Input)

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(EmbeddingResponse{
			Object: "list",
			Data: []EmbeddingData{
				{Object: "embedding", Embedding: []float64{0.1, 0.2, 0.3}, Index: 0},
				{Object: "embedding", Embedding: []float64{0.4, 0.5, 0.6}, Index: 1},
			},
			Model: "text-embedding-ada-002",
			Usage: Usage{PromptTokens: 2, CompletionTokens: 0, TotalTokens: 2},
		})
	}))
	defer server.Close()

	client := NewClient(ClientOptions{BaseURL: server.URL})

	// Act
	resp, err := client.Embeddings(context.Background(), EmbeddingRequest{
		Model: "text-embedding-ada-002",
		Input: []string{"hello", "world"},
	})

	// Assert
	require.NoError(t, err)
	assert.Equal(t, "list", resp.Object)
	require.Len(t, resp.Data, 2)
	assert.Equal(t, []float64{0.1, 0.2, 0.3}, resp.Data[0].Embedding)
	assert.Equal(t, 0, resp.Data[0].Index)
	assert.Equal(t, []float64{0.4, 0.5, 0.6}, resp.Data[1].Embedding)
	assert.Equal(t, 1, resp.Data[1].Index)
	assert.Equal(t, "text-embedding-ada-002", resp.Model)
}

func TestModels(t *testing.T) {
	// Arrange
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, "/v1/models", r.URL.Path)
		assert.Equal(t, http.MethodGet, r.Method)

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(ModelListResponse{
			Object: "list",
			Data: []ModelInfo{
				{ID: "gpt-4", Object: "model", OwnedBy: "openai"},
				{ID: "claude-3", Object: "model", OwnedBy: "anthropic"},
			},
		})
	}))
	defer server.Close()

	client := NewClient(ClientOptions{BaseURL: server.URL})

	// Act
	resp, err := client.Models(context.Background())

	// Assert
	require.NoError(t, err)
	assert.Equal(t, "list", resp.Object)
	require.Len(t, resp.Data, 2)
	assert.Equal(t, "gpt-4", resp.Data[0].ID)
	assert.Equal(t, "openai", resp.Data[0].OwnedBy)
	assert.Equal(t, "claude-3", resp.Data[1].ID)
	assert.Equal(t, "anthropic", resp.Data[1].OwnedBy)
}

func TestChatStream(t *testing.T) {
	// Arrange
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, "/v1/chat/completions", r.URL.Path)
		assert.Equal(t, http.MethodPost, r.Method)

		// Verify streaming is enabled
		var req ChatCompleteRequest
		err := json.NewDecoder(r.Body).Decode(&req)
		require.NoError(t, err)
		assert.True(t, req.Stream)

		w.Header().Set("Content-Type", "text/event-stream")
		flusher, ok := w.(http.Flusher)
		require.True(t, ok)

		chunks := []StreamChunk{
			{
				ID:      "stream-1",
				Object:  "chat.completion.chunk",
				Created: 1234567890,
				Model:   "gpt-4",
				Choices: []StreamChoice{{
					Index:        0,
					Delta:        map[string]string{"content": "Hello"},
					FinishReason: nil,
				}},
			},
			{
				ID:      "stream-1",
				Object:  "chat.completion.chunk",
				Created: 1234567890,
				Model:   "gpt-4",
				Choices: []StreamChoice{{
					Index:        0,
					Delta:        map[string]string{"content": " world"},
					FinishReason: nil,
				}},
			},
			{
				ID:      "stream-1",
				Object:  "chat.completion.chunk",
				Created: 1234567890,
				Model:   "gpt-4",
				Choices: []StreamChoice{{
					Index:        0,
					Delta:        map[string]string{},
					FinishReason: strPtr("stop"),
				}},
			},
		}

		for _, chunk := range chunks {
			data, _ := json.Marshal(chunk)
			fmt.Fprintf(w, "data: %s\n\n", data)
			flusher.Flush()
		}
		fmt.Fprintf(w, "data: [DONE]\n\n")
		flusher.Flush()
	}))
	defer server.Close()

	client := NewClient(ClientOptions{BaseURL: server.URL})

	// Act
	ch, err := client.ChatStream(context.Background(), ChatCompleteRequest{
		Model:    "gpt-4",
		Messages: []ChatMessage{{Role: "user", Content: "Hi"}},
	})

	// Assert
	require.NoError(t, err)

	var collected []StreamChunk
	for chunk := range ch {
		collected = append(collected, chunk)
	}

	require.Len(t, collected, 3)
	assert.Equal(t, "Hello", collected[0].Choices[0].Delta["content"])
	assert.Equal(t, " world", collected[1].Choices[0].Delta["content"])
	require.NotNil(t, collected[2].Choices[0].FinishReason)
	assert.Equal(t, "stop", *collected[2].Choices[0].FinishReason)
}

func TestRetryOn429(t *testing.T) {
	// Arrange
	var attempts int32

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := atomic.AddInt32(&attempts, 1)
		if n <= 2 {
			w.Header().Set("Retry-After", "1")
			w.WriteHeader(http.StatusTooManyRequests)
			fmt.Fprintf(w, `{"message":"rate limited"}`)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(ChatCompleteResponse{
			ID:      "chat-r",
			Object:  "chat.completion",
			Created: 1234567890,
			Model:   "gpt-4",
			Choices: []ChatChoice{{
				Index:   0,
				Message: ChatMessage{Role: "assistant", Content: "OK"},
			}},
			Usage: Usage{PromptTokens: 1, CompletionTokens: 1, TotalTokens: 2},
		})
	}))
	defer server.Close()

	client := NewClient(ClientOptions{
		BaseURL:    server.URL,
		MaxRetries: 5,
	})

	// Act
	resp, err := client.ChatComplete(context.Background(), ChatCompleteRequest{
		Model:    "gpt-4",
		Messages: []ChatMessage{{Role: "user", Content: "Hi"}},
	})

	// Assert
	require.NoError(t, err)
	assert.Equal(t, "chat-r", resp.ID)
	assert.Equal(t, int32(3), atomic.LoadInt32(&attempts))
}

func TestRetryOn500(t *testing.T) {
	// Arrange
	var attempts int32

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := atomic.AddInt32(&attempts, 1)
		if n <= 2 {
			w.WriteHeader(http.StatusInternalServerError)
			fmt.Fprintf(w, `{"message":"internal error"}`)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(ChatCompleteResponse{
			ID:      "chat-s",
			Object:  "chat.completion",
			Created: 1234567890,
			Model:   "gpt-4",
			Choices: []ChatChoice{{
				Index:   0,
				Message: ChatMessage{Role: "assistant", Content: "OK"},
			}},
			Usage: Usage{PromptTokens: 1, CompletionTokens: 1, TotalTokens: 2},
		})
	}))
	defer server.Close()

	client := NewClient(ClientOptions{
		BaseURL:    server.URL,
		MaxRetries: 5,
	})

	// Act
	resp, err := client.ChatComplete(context.Background(), ChatCompleteRequest{
		Model:    "gpt-4",
		Messages: []ChatMessage{{Role: "user", Content: "Hi"}},
	})

	// Assert
	require.NoError(t, err)
	assert.Equal(t, "chat-s", resp.ID)
	assert.Equal(t, int32(3), atomic.LoadInt32(&attempts))
}

func TestMaxRetries(t *testing.T) {
	// Arrange
	var attempts int32

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&attempts, 1)
		w.WriteHeader(http.StatusInternalServerError)
		fmt.Fprintf(w, `{"message":"always failing"}`)
	}))
	defer server.Close()

	client := NewClient(ClientOptions{
		BaseURL:    server.URL,
		MaxRetries: 2,
	})

	// Act
	_, err := client.ChatComplete(context.Background(), ChatCompleteRequest{
		Model:    "gpt-4",
		Messages: []ChatMessage{{Role: "user", Content: "Hi"}},
	})

	// Assert
	require.Error(t, err)
	gwErr, ok := err.(*GatewayError)
	require.True(t, ok)
	assert.Equal(t, 500, gwErr.Status)
	assert.Equal(t, "always failing", gwErr.Message)
	// 1 initial attempt + 2 retries = 3 total
	assert.Equal(t, int32(3), atomic.LoadInt32(&attempts))
}

func TestAPIKeySentInHeader(t *testing.T) {
	// Arrange
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, "Bearer sk-test-key-123", r.Header.Get("Authorization"))

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(ChatCompleteResponse{
			ID:      "chat-key",
			Object:  "chat.completion",
			Created: 1234567890,
			Model:   "gpt-4",
			Choices: []ChatChoice{{
				Index:   0,
				Message: ChatMessage{Role: "assistant", Content: "OK"},
			}},
			Usage: Usage{PromptTokens: 1, CompletionTokens: 1, TotalTokens: 2},
		})
	}))
	defer server.Close()

	client := NewClient(ClientOptions{
		BaseURL: server.URL,
		APIKey:  "sk-test-key-123",
	})

	// Act
	_, err := client.ChatComplete(context.Background(), ChatCompleteRequest{
		Model:    "gpt-4",
		Messages: []ChatMessage{{Role: "user", Content: "Hi"}},
	})

	// Assert
	require.NoError(t, err)
}

func TestGatewayError(t *testing.T) {
	// Arrange
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]string{
			"message": "invalid model",
			"code":    "model_not_found",
		})
	}))
	defer server.Close()

	client := NewClient(ClientOptions{
		BaseURL:    server.URL,
		MaxRetries: 0, // no retries for 4xx errors
	})

	// Act
	_, err := client.ChatComplete(context.Background(), ChatCompleteRequest{
		Model:    "invalid",
		Messages: []ChatMessage{{Role: "user", Content: "Hi"}},
	})

	// Assert
	require.Error(t, err)
	gwErr, ok := err.(*GatewayError)
	require.True(t, ok)
	assert.Equal(t, 400, gwErr.Status)
	assert.Equal(t, "invalid model", gwErr.Message)
	assert.Equal(t, "model_not_found", gwErr.Code)
	assert.Equal(t, "invalid model", gwErr.Error())
}

func TestGatewayErrorWithoutJSON(t *testing.T) {
	// Arrange
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
		fmt.Fprintf(w, "service unavailable")
	}))
	defer server.Close()

	client := NewClient(ClientOptions{
		BaseURL:    server.URL,
		MaxRetries: 0,
	})

	// Act
	_, err := client.Models(context.Background())

	// Assert
	require.Error(t, err)
	gwErr, ok := err.(*GatewayError)
	require.True(t, ok)
	assert.Equal(t, 503, gwErr.Status)
	assert.Equal(t, "503 Service Unavailable", gwErr.Message)
	assert.Equal(t, "", gwErr.Code)
}

func TestContextCancellation(t *testing.T) {
	// Arrange
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Simulate slow response
		time.Sleep(5 * time.Second)
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	client := NewClient(ClientOptions{
		BaseURL:    server.URL,
		MaxRetries: 0,
	})

	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()

	// Act
	_, err := client.ChatComplete(ctx, ChatCompleteRequest{
		Model:    "gpt-4",
		Messages: []ChatMessage{{Role: "user", Content: "Hi"}},
	})

	// Assert
	require.Error(t, err)
}

func TestChatStreamError(t *testing.T) {
	// Arrange
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]string{
			"message": "streaming not supported",
		})
	}))
	defer server.Close()

	client := NewClient(ClientOptions{
		BaseURL:    server.URL,
		MaxRetries: 0,
	})

	// Act
	_, err := client.ChatStream(context.Background(), ChatCompleteRequest{
		Model:    "gpt-4",
		Messages: []ChatMessage{{Role: "user", Content: "Hi"}},
	})

	// Assert
	require.Error(t, err)
	gwErr, ok := err.(*GatewayError)
	require.True(t, ok)
	assert.Equal(t, 400, gwErr.Status)
	assert.Equal(t, "streaming not supported", gwErr.Message)
}

func TestEmbeddingsWithMultipleInputs(t *testing.T) {
	// Arrange
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, "/v1/embeddings", r.URL.Path)

		var req EmbeddingRequest
		err := json.NewDecoder(r.Body).Decode(&req)
		require.NoError(t, err)
		assert.Len(t, req.Input, 3)

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(EmbeddingResponse{
			Object: "list",
			Data: []EmbeddingData{
				{Object: "embedding", Embedding: []float64{0.1, 0.2}, Index: 0},
				{Object: "embedding", Embedding: []float64{0.3, 0.4}, Index: 1},
				{Object: "embedding", Embedding: []float64{0.5, 0.6}, Index: 2},
			},
			Model: "text-embedding-ada-002",
			Usage: Usage{PromptTokens: 6, CompletionTokens: 0, TotalTokens: 6},
		})
	}))
	defer server.Close()

	client := NewClient(ClientOptions{BaseURL: server.URL})

	// Act
	resp, err := client.Embeddings(context.Background(), EmbeddingRequest{
		Model: "text-embedding-ada-002",
		Input: []string{"first", "second", "third"},
	})

	// Assert
	require.NoError(t, err)
	require.Len(t, resp.Data, 3)
	assert.Equal(t, []float64{0.1, 0.2}, resp.Data[0].Embedding)
	assert.Equal(t, []float64{0.3, 0.4}, resp.Data[1].Embedding)
	assert.Equal(t, []float64{0.5, 0.6}, resp.Data[2].Embedding)
}

func TestRetryDelay(t *testing.T) {
	client := NewClient(ClientOptions{BaseURL: "https://example.com"})

	t.Run("exponential backoff without Retry-After header", func(t *testing.T) {
		delay0 := client.retryDelay(0, "")
		delay1 := client.retryDelay(1, "")
		delay2 := client.retryDelay(2, "")

		assert.Equal(t, 1*time.Second, delay0)
		assert.Equal(t, 2*time.Second, delay1)
		assert.Equal(t, 4*time.Second, delay2)
	})

	t.Run("respects Retry-After header", func(t *testing.T) {
		delay := client.retryDelay(0, "5")
		assert.Equal(t, 5*time.Second, delay)
	})

	t.Run("caps exponential backoff at 30 seconds", func(t *testing.T) {
		delay := client.retryDelay(10, "")
		assert.Equal(t, 30*time.Second, delay)
	})

	t.Run("ignores non-numeric Retry-After header", func(t *testing.T) {
		delay := client.retryDelay(0, "invalid")
		assert.Equal(t, 1*time.Second, delay)
	})
}

func TestModelsRequestNoBody(t *testing.T) {
	// Arrange
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, "/v1/models", r.URL.Path)
		assert.Equal(t, http.MethodGet, r.Method)
		assert.Equal(t, "application/json", r.Header.Get("Content-Type"))

		// Verify no body is sent
		buf := make([]byte, 1024)
		n, _ := r.Body.Read(buf)
		assert.Equal(t, 0, n)

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(ModelListResponse{
			Object: "list",
			Data:   []ModelInfo{},
		})
	}))
	defer server.Close()

	client := NewClient(ClientOptions{BaseURL: server.URL})

	// Act
	resp, err := client.Models(context.Background())

	// Assert
	require.NoError(t, err)
	assert.Equal(t, "list", resp.Object)
	assert.Empty(t, resp.Data)
}

// strPtr is a helper to create a pointer to a string value.
func strPtr(s string) *string {
	return &s
}
