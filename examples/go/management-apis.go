// Go SDK Example: Management APIs
//
// Demonstrates provider, account, and API key management.
//
// Usage:
//   go run examples/go/management-apis.go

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

	// Provider Management
	fmt.Println("=== Provider Management ===\n")

	providers, err := client.ListProviders()
	if err != nil {
		fmt.Printf("Error: %v\n", err)
		return
	}

	fmt.Printf("Total providers: %d\n", providers.Total)
	for _, provider := range providers.Providers {
		status := "disabled"
		if provider.Enabled {
			status = "enabled"
		}
		fmt.Printf("- %s: %s (%s)\n", provider.ID, provider.Type, status)
	}
	fmt.Println()

	// Account Management
	fmt.Println("=== Account Management ===\n")

	accounts, err := client.ListAccounts()
	if err != nil {
		fmt.Printf("Error: %v\n", err)
		return
	}

	fmt.Printf("Total accounts: %d\n", accounts.Total)
	for _, account := range accounts.Accounts {
		status := "disabled"
		if account.Enabled {
			status = "enabled"
		}
		fmt.Printf("- %s: provider=%s (%s)\n", account.ID, account.ProviderID, status)
	}
	fmt.Println()

	// API Key Management
	fmt.Println("=== API Key Management ===\n")

	keys, err := client.ListAPIKeys()
	if err != nil {
		fmt.Printf("Error: %v\n", err)
		return
	}

	fmt.Printf("Total API keys: %d\n", keys.Total)
	for _, key := range keys.Keys {
		fmt.Printf("- %s: %s (%s)\n", key.ID, key.Name, key.KeyType)
	}
	fmt.Println()

	// Create a new API key
	fmt.Println("Creating new API key...")
	newKey, err := client.CreateAPIKey("test-key")
	if err != nil {
		fmt.Printf("Error: %v\n", err)
		return
	}

	fmt.Printf("Created: %s\n", newKey.ID)
	fmt.Printf("Key: %s\n", newKey.Key)
	fmt.Println("⚠️  Store this key securely - it will not be shown again\n")

	// Health Check
	fmt.Println("=== Health Check ===\n")

	health, err := client.Health()
	if err != nil {
		fmt.Printf("Error: %v\n", err)
		return
	}

	fmt.Printf("Healthy: %v\n", health.Healthy)
	fmt.Printf("Version: %s\n", health.Version)
	fmt.Printf("Uptime: %s\n\n", health.Uptime)

	// Metrics
	fmt.Println("=== Metrics ===\n")

	metrics, err := client.Metrics()
	if err != nil {
		fmt.Printf("Error: %v\n", err)
		return
	}

	if metrics.Requests != nil {
		fmt.Printf("Total requests: %d\n", metrics.Requests.Total)
		fmt.Printf("Success: %d\n", metrics.Requests.Success)
		fmt.Printf("Errors: %d\n", metrics.Requests.Errors)
	}
	if metrics.Latency != nil {
		fmt.Printf("P50 latency: %.2f ms\n", metrics.Latency.P50)
		fmt.Printf("P95 latency: %.2f ms\n", metrics.Latency.P95)
		fmt.Printf("P99 latency: %.2f ms\n", metrics.Latency.P99)
	}
	fmt.Println()

	// Audit Log
	fmt.Println("=== Audit Log ===\n")

	audit, err := client.Audit(50, "")
	if err != nil {
		fmt.Printf("Error: %v\n", err)
		return
	}

	fmt.Printf("Recent entries: %d\n", len(audit.Entries))
	for i, entry := range audit.Entries {
		if i >= 5 {
			break
		}
		fmt.Printf("- %s: %s on %s (%s)\n", entry.Timestamp, entry.Action, entry.Resource, entry.Result)
	}
}
