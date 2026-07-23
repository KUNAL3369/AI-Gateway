package aigateway

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// Client is the AIGateway REST API client.
type Client struct {
	baseURL    string
	apiKey     string
	timeout    time.Duration
	maxRetries int
	httpClient *http.Client
}

// NewClient creates a new AIGateway client.
func NewClient(opts ClientOptions) *Client {
	timeout := 30 * time.Second
	if opts.Timeout > 0 {
		timeout = time.Duration(opts.Timeout) * time.Second
	}

	maxRetries := 3
	if opts.MaxRetries > 0 {
		maxRetries = opts.MaxRetries
	}

	return &Client{
		baseURL:    strings.TrimRight(opts.BaseURL, "/"),
		apiKey:     opts.APIKey,
		timeout:    timeout,
		maxRetries: maxRetries,
		httpClient: &http.Client{Timeout: timeout},
	}
}

// ChatComplete sends a non-streaming chat completion request.
func (c *Client) ChatComplete(ctx context.Context, req ChatCompleteRequest) (*ChatCompleteResponse, error) {
	req.Stream = false
	var result ChatCompleteResponse
	err := c.doRequest(ctx, http.MethodPost, "/v1/chat/completions", req, &result)
	if err != nil {
		return nil, err
	}
	return &result, nil
}

// ChatStream sends a streaming chat completion request and returns a channel of chunks.
func (c *Client) ChatStream(ctx context.Context, req ChatCompleteRequest) (<-chan StreamChunk, error) {
	req.Stream = true

	body, err := json.Marshal(req)
	if err != nil {
		return nil, fmt.Errorf("marshal request: %w", err)
	}

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/v1/chat/completions", bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("create request: %w", err)
	}

	c.setHeaders(httpReq)

	resp, err := c.httpClient.Do(httpReq)
	if err != nil {
		return nil, fmt.Errorf("send request: %w", err)
	}

	if resp.StatusCode >= 400 {
		resp.Body.Close()
		return nil, c.parseErrorResponse(resp)
	}

	chunks := make(chan StreamChunk, 64)

	go func() {
		defer close(chunks)
		defer resp.Body.Close()

		scanner := bufio.NewScanner(resp.Body)
		for scanner.Scan() {
			line := scanner.Text()
			if !strings.HasPrefix(line, "data: ") {
				continue
			}

			data := strings.TrimPrefix(line, "data: ")
			if data == "[DONE]" {
				return
			}

			var chunk StreamChunk
			if err := json.Unmarshal([]byte(data), &chunk); err != nil {
				continue
			}

			select {
			case chunks <- chunk:
			case <-ctx.Done():
				return
			}
		}
	}()

	return chunks, nil
}

// Embeddings creates embeddings for the given input.
func (c *Client) Embeddings(ctx context.Context, req EmbeddingRequest) (*EmbeddingResponse, error) {
	var result EmbeddingResponse
	err := c.doRequest(ctx, http.MethodPost, "/v1/embeddings", req, &result)
	if err != nil {
		return nil, err
	}
	return &result, nil
}

// Models lists available models.
func (c *Client) Models(ctx context.Context) (*ModelListResponse, error) {
	var result ModelListResponse
	err := c.doRequest(ctx, http.MethodGet, "/v1/models", nil, &result)
	if err != nil {
		return nil, err
	}
	return &result, nil
}

// -------------------------------------------------------------------------
// Management API — Providers
// -------------------------------------------------------------------------

// ListProviders returns all registered providers.
func (c *Client) ListProviders(ctx context.Context) (*ProviderListResponse, error) {
	var result ProviderListResponse
	err := c.doRequest(ctx, http.MethodGet, "/providers", nil, &result)
	if err != nil {
		return nil, err
	}
	return &result, nil
}

// GetProvider returns details for a specific provider.
func (c *Client) GetProvider(ctx context.Context, id string) (*ProviderInfo, error) {
	var result ProviderInfo
	err := c.doRequest(ctx, http.MethodGet, "/providers/"+id, nil, &result)
	if err != nil {
		return nil, err
	}
	return &result, nil
}

// EnableProvider enables a provider.
func (c *Client) EnableProvider(ctx context.Context, id string) error {
	return c.doRequest(ctx, http.MethodPost, "/providers/"+id+"/enable", nil, nil)
}

// DisableProvider disables a provider.
func (c *Client) DisableProvider(ctx context.Context, id string) error {
	return c.doRequest(ctx, http.MethodPost, "/providers/"+id+"/disable", nil, nil)
}

// -------------------------------------------------------------------------
// Management API — Accounts
// -------------------------------------------------------------------------

// ListAccounts returns all provider accounts.
func (c *Client) ListAccounts(ctx context.Context) (*AccountListResponse, error) {
	var result AccountListResponse
	err := c.doRequest(ctx, http.MethodGet, "/accounts", nil, &result)
	if err != nil {
		return nil, err
	}
	return &result, nil
}

// GetAccount returns details for a specific account.
func (c *Client) GetAccount(ctx context.Context, id string) (*AccountInfo, error) {
	var result AccountInfo
	err := c.doRequest(ctx, http.MethodGet, "/accounts/"+id, nil, &result)
	if err != nil {
		return nil, err
	}
	return &result, nil
}

// -------------------------------------------------------------------------
// Management API — API Keys
// -------------------------------------------------------------------------

// ListAPIKeys returns all API keys.
func (c *Client) ListAPIKeys(ctx context.Context) (*ApiKeyListResponse, error) {
	var result ApiKeyListResponse
	err := c.doRequest(ctx, http.MethodGet, "/api-keys", nil, &result)
	if err != nil {
		return nil, err
	}
	return &result, nil
}

// CreateAPIKey creates a new API key.
func (c *Client) CreateAPIKey(ctx context.Context, name string) (*ApiKeyCreateResponse, error) {
	body := map[string]string{"name": name}
	var result ApiKeyCreateResponse
	err := c.doRequest(ctx, http.MethodPost, "/api-keys", body, &result)
	if err != nil {
		return nil, err
	}
	return &result, nil
}

// RevokeAPIKey revokes an API key.
func (c *Client) RevokeAPIKey(ctx context.Context, id string) error {
	return c.doRequest(ctx, http.MethodPost, "/api-keys/"+id+"/revoke", nil, nil)
}

// -------------------------------------------------------------------------
// Management API — Metrics
// -------------------------------------------------------------------------

// Metrics returns gateway performance metrics.
func (c *Client) Metrics(ctx context.Context) (*GatewayMetrics, error) {
	var result GatewayMetrics
	err := c.doRequest(ctx, http.MethodGet, "/metrics", nil, &result)
	if err != nil {
		return nil, err
	}
	return &result, nil
}

// -------------------------------------------------------------------------
// Management API — Health
// -------------------------------------------------------------------------

// Health returns gateway health status.
func (c *Client) Health(ctx context.Context) (*HealthStatus, error) {
	var result HealthStatus
	err := c.doRequest(ctx, http.MethodGet, "/healthz", nil, &result)
	if err != nil {
		return nil, err
	}
	return &result, nil
}

// Ready returns true if the gateway is ready to accept traffic.
func (c *Client) Ready(ctx context.Context) bool {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+"/readyz", nil)
	if err != nil {
		return false
	}
	c.setHeaders(req)
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	return resp.StatusCode == http.StatusOK
}

// -------------------------------------------------------------------------
// Management API — Plugins
// -------------------------------------------------------------------------

// ListPlugins returns all registered plugins.
func (c *Client) ListPlugins(ctx context.Context) (*PluginListResponse, error) {
	var result PluginListResponse
	err := c.doRequest(ctx, http.MethodGet, "/plugins", nil, &result)
	if err != nil {
		return nil, err
	}
	return &result, nil
}

// GetPlugin returns details for a specific plugin.
func (c *Client) GetPlugin(ctx context.Context, id string) (*PluginInfo, error) {
	var result PluginInfo
	err := c.doRequest(ctx, http.MethodGet, "/plugins/"+id, nil, &result)
	if err != nil {
		return nil, err
	}
	return &result, nil
}

// ReloadPlugin hot-reloads a plugin by ID.
func (c *Client) ReloadPlugin(ctx context.Context, id string) error {
	return c.doRequest(ctx, http.MethodPost, "/plugins/"+id+"/reload", nil, nil)
}

// RemovePlugin removes a plugin by ID.
func (c *Client) RemovePlugin(ctx context.Context, id string) error {
	return c.doRequest(ctx, http.MethodDelete, "/plugins/"+id, nil, nil)
}

// -------------------------------------------------------------------------
// Management API — Tenants
// -------------------------------------------------------------------------

// ListTenants returns all tenants.
func (c *Client) ListTenants(ctx context.Context) (*TenantListResponse, error) {
	var result TenantListResponse
	err := c.doRequest(ctx, http.MethodGet, "/tenants", nil, &result)
	if err != nil {
		return nil, err
	}
	return &result, nil
}

// GetTenant returns details for a specific tenant.
func (c *Client) GetTenant(ctx context.Context, id string) (*TenantInfo, error) {
	var result TenantInfo
	err := c.doRequest(ctx, http.MethodGet, "/tenants/"+id, nil, &result)
	if err != nil {
		return nil, err
	}
	return &result, nil
}

// -------------------------------------------------------------------------
// Management API — Audit
// -------------------------------------------------------------------------

// Audit returns audit log entries.
func (c *Client) Audit(ctx context.Context, limit int, eventType string) (*AuditListResponse, error) {
	path := fmt.Sprintf("/audit?limit=%d", limit)
	if eventType != "" {
		path += "&type=" + eventType
	}
	var result AuditListResponse
	err := c.doRequest(ctx, http.MethodGet, path, nil, &result)
	if err != nil {
		return nil, err
	}
	return &result, nil
}

// -------------------------------------------------------------------------
// Internal
// -------------------------------------------------------------------------

func (c *Client) doRequest(ctx context.Context, method, path string, body any, result any) error {
	var bodyReader io.Reader

	if body != nil && method != http.MethodGet {
		data, err := json.Marshal(body)
		if err != nil {
			return fmt.Errorf("marshal request: %w", err)
		}
		bodyReader = bytes.NewReader(data)
	}

	var lastErr error

	for attempt := 0; attempt <= c.maxRetries; attempt++ {
		req, err := http.NewRequestWithContext(ctx, method, c.baseURL+path, bodyReader)
		if err != nil {
			return fmt.Errorf("create request: %w", err)
		}

		c.setHeaders(req)

		resp, err := c.httpClient.Do(req)
		if err != nil {
			return fmt.Errorf("send request: %w", err)
		}

		if resp.StatusCode == http.StatusTooManyRequests {
			resp.Body.Close()
			delay := c.retryDelay(attempt, resp.Header.Get("Retry-After"))
			select {
			case <-time.After(delay):
				continue
			case <-ctx.Done():
				return ctx.Err()
			}
		}

		if resp.StatusCode >= 400 {
			resp.Body.Close()
			gwErr := c.parseErrorResponse(resp)
			lastErr = gwErr
			if gwErr.Status >= 500 && attempt < c.maxRetries {
				delay := c.retryDelay(attempt, "")
				select {
				case <-time.After(delay):
					continue
				case <-ctx.Done():
					return ctx.Err()
				}
			}
			return gwErr
		}

		defer resp.Body.Close()
		return json.NewDecoder(resp.Body).Decode(result)
	}

	if lastErr != nil {
		return lastErr
	}
	return fmt.Errorf("max retries exceeded")
}

func (c *Client) setHeaders(req *http.Request) {
	req.Header.Set("Content-Type", "application/json")
	if c.apiKey != "" {
		req.Header.Set("Authorization", "Bearer "+c.apiKey)
	}
}

func (c *Client) retryDelay(attempt int, retryAfter string) time.Duration {
	if retryAfter != "" {
		if seconds, err := strconv.Atoi(retryAfter); err == nil {
			return time.Duration(seconds) * time.Second
		}
	}
	delayMs := math.Min(float64(1000*math.Pow(2, float64(attempt))), 30000)
	return time.Duration(delayMs) * time.Millisecond
}

func (c *Client) parseErrorResponse(resp *http.Response) *GatewayError {
	body, _ := io.ReadAll(resp.Body)
	var parsed struct {
		Message string `json:"message"`
		Code    string `json:"code"`
	}
	_ = json.Unmarshal(body, &parsed)

	msg := parsed.Message
	if msg == "" {
		msg = resp.Status
	}

	return &GatewayError{
		Status:  resp.StatusCode,
		Message: msg,
		Code:    parsed.Code,
	}
}
