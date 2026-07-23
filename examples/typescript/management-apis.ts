/**
 * TypeScript SDK Example: Management APIs
 *
 * Demonstrates provider, account, and API key management.
 *
 * Usage:
 *   npx tsx examples/typescript/management-apis.ts
 */

import { AIGatewayClient } from '@aigateway/sdk';

async function main() {
  const client = new AIGatewayClient(
    process.env.AIGATEWAY_URL || 'http://localhost:8787',
    process.env.AIGATEWAY_API_KEY
  );

  // Provider Management
  console.log('=== Provider Management ===\n');

  const providers = await client.providers.list();
  console.log('Total providers:', providers.total);
  for (const provider of providers.providers) {
    console.log(`- ${provider.id}: ${provider.type} (${provider.enabled ? 'enabled' : 'disabled'})`);
  }
  console.log();

  // Account Management
  console.log('=== Account Management ===\n');

  const accounts = await client.accounts.list();
  console.log('Total accounts:', accounts.total);
  for (const account of accounts.accounts) {
    console.log(`- ${account.id}: provider=${account.providerId} (${account.enabled ? 'enabled' : 'disabled'})`);
  }
  console.log();

  // API Key Management
  console.log('=== API Key Management ===\n');

  const keys = await client.apiKeys.list();
  console.log('Total API keys:', keys.total);
  for (const key of keys.keys) {
    console.log(`- ${key.id}: ${key.name} (${key.keyType})`);
  }
  console.log();

  // Create a new API key
  console.log('Creating new API key...');
  const newKey = await client.apiKeys.create('test-key');
  console.log('Created:', newKey.id);
  console.log('Key:', newKey.key);
  console.log('⚠️  Store this key securely - it will not be shown again\n');

  // Health Check
  console.log('=== Health Check ===\n');

  const health = await client.health.health();
  console.log('Healthy:', health.healthy);
  console.log('Version:', health.version);
  console.log('Uptime:', health.uptime);
  console.log();

  // Metrics
  console.log('=== Metrics ===\n');

  const metrics = await client.metrics.get();
  if (metrics.requests) {
    console.log('Total requests:', metrics.requests.total);
    console.log('Success:', metrics.requests.success);
    console.log('Errors:', metrics.requests.errors);
  }
  if (metrics.latency) {
    console.log('P50 latency:', metrics.latency.p50, 'ms');
    console.log('P95 latency:', metrics.latency.p95, 'ms');
    console.log('P99 latency:', metrics.latency.p99, 'ms');
  }
  console.log();

  // Audit Log
  console.log('=== Audit Log ===\n');

  const audit = await client.audit();
  console.log('Recent entries:', audit.entries.length);
  for (const entry of audit.entries.slice(0, 5)) {
    console.log(`- ${entry.timestamp}: ${entry.action} on ${entry.resource} (${entry.result})`);
  }
}

main().catch(console.error);
