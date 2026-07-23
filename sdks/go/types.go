package aigateway

// ClientOptions holds configuration for the AIGateway client.
type ClientOptions struct {
	BaseURL    string
	APIKey     string
	Timeout    int // seconds
	MaxRetries int
}

// ChatMessage represents a message in a chat conversation.
type ChatMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

// ChatCompleteRequest is the request body for chat completions.
type ChatCompleteRequest struct {
	Model       string        `json:"model"`
	Messages    []ChatMessage `json:"messages"`
	MaxTokens   *int          `json:"max_tokens,omitempty"`
	Temperature *float64      `json:"temperature,omitempty"`
	Stream      bool          `json:"stream"`
}

// ChatChoice represents a single completion choice.
type ChatChoice struct {
	Index        int         `json:"index"`
	Message      ChatMessage `json:"message"`
	FinishReason *string     `json:"finish_reason"`
}

// Usage represents token usage information.
type Usage struct {
	PromptTokens     int `json:"prompt_tokens"`
	CompletionTokens int `json:"completion_tokens"`
	TotalTokens      int `json:"total_tokens"`
}

// ChatCompleteResponse is the response from a chat completion request.
type ChatCompleteResponse struct {
	ID      string       `json:"id"`
	Object  string       `json:"object"`
	Created int64        `json:"created"`
	Model   string       `json:"model"`
	Choices []ChatChoice `json:"choices"`
	Usage   Usage        `json:"usage"`
}

// EmbeddingRequest is the request body for embeddings.
type EmbeddingRequest struct {
	Model string   `json:"model"`
	Input []string `json:"input"`
}

// EmbeddingData represents a single embedding vector.
type EmbeddingData struct {
	Object    string    `json:"object"`
	Embedding []float64 `json:"embedding"`
	Index     int       `json:"index"`
}

// EmbeddingResponse is the response from an embedding request.
type EmbeddingResponse struct {
	Object string          `json:"object"`
	Data   []EmbeddingData `json:"data"`
	Model  string          `json:"model"`
	Usage  Usage           `json:"usage"`
}

// ModelInfo represents an available model.
type ModelInfo struct {
	ID        string `json:"id"`
	Object    string `json:"object"`
	CreatedBy string `json:"created_by,omitempty"`
	OwnedBy   string `json:"owned_by,omitempty"`
}

// ModelListResponse is the response from listing models.
type ModelListResponse struct {
	Object string      `json:"object"`
	Data   []ModelInfo `json:"data"`
}

// StreamChoice represents a single streaming choice.
type StreamChoice struct {
	Index        int               `json:"index"`
	Delta        map[string]string `json:"delta"`
	FinishReason *string           `json:"finish_reason"`
}

// StreamChunk represents a single SSE chunk from streaming.
type StreamChunk struct {
	ID      string         `json:"id"`
	Object  string         `json:"object"`
	Created int64          `json:"created"`
	Model   string         `json:"model"`
	Choices []StreamChoice `json:"choices"`
}

// GatewayError represents an error response from the gateway.
type GatewayError struct {
	Status  int
	Message string
	Code    string
}

func (e *GatewayError) Error() string {
	return e.Message
}

// ---------------------------------------------------------------------------
// Management API Types
// ---------------------------------------------------------------------------

// ProviderInfo represents a registered LLM provider.
type ProviderInfo struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Type    string   `json:"type"`
	Enabled bool     `json:"enabled"`
	BaseURL string   `json:"baseUrl,omitempty"`
	Models  []string `json:"models,omitempty"`
}

// ProviderListResponse is the response from listing providers.
type ProviderListResponse struct {
	Providers []ProviderInfo `json:"providers"`
	Total     int            `json:"total"`
}

// AccountInfo represents a provider account.
type AccountInfo struct {
	ID         string `json:"id"`
	ProviderID string `json:"providerId"`
	Enabled    bool   `json:"enabled"`
	Status     string `json:"status,omitempty"`
}

// AccountListResponse is the response from listing accounts.
type AccountListResponse struct {
	Accounts []AccountInfo `json:"accounts"`
	Total    int           `json:"total"`
}

// ApiKeyInfo represents an API key.
type ApiKeyInfo struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	KeyType   string `json:"keyType"`
	Enabled   bool   `json:"enabled"`
	CreatedAt string `json:"createdAt,omitempty"`
}

// ApiKeyListResponse is the response from listing API keys.
type ApiKeyListResponse struct {
	Keys  []ApiKeyInfo `json:"keys"`
	Total int          `json:"total"`
}

// ApiKeyCreateResponse is the response from creating an API key.
type ApiKeyCreateResponse struct {
	ID  string `json:"id"`
	Key string `json:"key"`
}

// GatewayMetrics represents gateway performance metrics.
type GatewayMetrics struct {
	Requests  *RequestMetrics         `json:"requests,omitempty"`
	Latency   *LatencyMetrics         `json:"latency,omitempty"`
	Providers map[string]ProviderMetricData `json:"providers,omitempty"`
	Cache     *CacheMetrics           `json:"cache,omitempty"`
}

type RequestMetrics struct {
	Total   int `json:"total"`
	Success int `json:"success"`
	Errors  int `json:"errors"`
}

type LatencyMetrics struct {
	P50 float64 `json:"p50"`
	P95 float64 `json:"p95"`
	P99 float64 `json:"p99"`
	Avg float64 `json:"avg"`
}

type ProviderMetricData struct {
	Requests   int     `json:"requests"`
	AvgLatency float64 `json:"avgLatency"`
	ErrorRate  float64 `json:"errorRate"`
}

type CacheMetrics struct {
	Hits   int `json:"hits"`
	Misses int `json:"misses"`
}

// HealthStatus represents gateway health information.
type HealthStatus struct {
	Healthy bool   `json:"healthy"`
	Version string `json:"version,omitempty"`
	Uptime  string `json:"uptime,omitempty"`
}

// PluginInfo represents a registered plugin.
type PluginInfo struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Type      string `json:"type"`
	Version   string `json:"version"`
	State     string `json:"state"`
	Uptime    *int64 `json:"uptime,omitempty"`
	LastError string `json:"lastError,omitempty"`
}

// PluginListResponse is the response from listing plugins.
type PluginListResponse struct {
	Plugins    []PluginInfo `json:"plugins"`
	Total      int          `json:"total"`
	SDKVersion string       `json:"sdkVersion"`
}

// TenantInfo represents a multi-tenant configuration.
type TenantInfo struct {
	ID        string   `json:"id"`
	Name      string   `json:"name"`
	Enabled   bool     `json:"enabled"`
	Providers []string `json:"providers,omitempty"`
	RateLimit string   `json:"rateLimit,omitempty"`
}

// TenantListResponse is the response from listing tenants.
type TenantListResponse struct {
	Tenants []TenantInfo `json:"tenants"`
	Total   int          `json:"total"`
}

// AuditEntry represents a single audit log entry.
type AuditEntry struct {
	Timestamp string `json:"timestamp"`
	Type      string `json:"type"`
	Actor     string `json:"actor"`
	Action    string `json:"action"`
	Resource  string `json:"resource"`
	Result    string `json:"result"`
}

// AuditListResponse is the response from listing audit entries.
type AuditListResponse struct {
	Entries []AuditEntry `json:"entries"`
	Total   int          `json:"total"`
}
