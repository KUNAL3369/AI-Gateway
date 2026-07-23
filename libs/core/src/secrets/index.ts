/**
 * Secrets management module for AIGateway.
 *
 * Provides abstractions for secret storage backends (environment variables,
 * HashiCorp Vault) with a unified SecretsProvider interface and Result-based
 * error handling.
 */

// Types
export type {
  SecretsErrorCode,
  SecretsError,
  SecretEntry,
  SecretsProvider,
  SecretsProviderType,
  SecretsProviderConfig,
  VaultConfig
} from "./types.js";

export { secretsError, createSecretEntry } from "./types.js";

// Providers
export { EnvSecretsProvider } from "./env-secrets-provider.js";
export { VaultSecretsProvider } from "./vault-secrets-provider.js";
