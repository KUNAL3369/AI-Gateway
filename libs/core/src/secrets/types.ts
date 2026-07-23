/**
 * Secrets management types for AIGateway.
 *
 * Provides abstractions for secret storage backends (env, Vault, etc.)
 * with a unified interface and Result-based error handling.
 */

import type { Result } from "@aigateway/shared";

// ---------------------------------------------------------------------------
// Error types
// ---------------------------------------------------------------------------

export type SecretsErrorCode =
  | "SECRET_NOT_FOUND"
  | "PROVIDER_CONNECTION_FAILED"
  | "PROVIDER_AUTH_FAILED"
  | "PROVIDER_UNAVAILABLE"
  | "KEY_INVALID"
  | "VALUE_INVALID"
  | "ROTATION_FAILED"
  | "LIST_FAILED"
  | "SET_FAILED";

export interface SecretsError {
  readonly code: SecretsErrorCode;
  readonly message: string;
  readonly cause?: unknown;
}

export function secretsError(
  code: SecretsErrorCode,
  message: string,
  cause?: unknown
): SecretsError {
  return { code, message, ...(cause !== undefined ? { cause } : {}) };
}

// ---------------------------------------------------------------------------
// Secret entry (read model — always frozen)
// ---------------------------------------------------------------------------

export interface SecretEntry {
  readonly key: string;
  readonly value: string;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/**
 * Create a frozen SecretEntry read model.
 */
export function createSecretEntry(
  key: string,
  value: string,
  version: number,
  createdAt: Date,
  updatedAt: Date
): Readonly<SecretEntry> {
  return Object.freeze({
    key,
    value,
    version,
    createdAt,
    updatedAt
  });
}

// ---------------------------------------------------------------------------
// Secrets provider interface
// ---------------------------------------------------------------------------

export interface SecretsProvider {
  /**
   * Retrieve a secret by key. Returns undefined if not found.
   */
  get(key: string): Promise<Result<SecretEntry | undefined, SecretsError>>;

  /**
   * Store or update a secret.
   */
  set(key: string, value: string): Promise<Result<SecretEntry, SecretsError>>;

  /**
   * Rotate a secret (create a new version or re-fetch from source).
   */
  rotate(key: string): Promise<Result<SecretEntry, SecretsError>>;

  /**
   * List secrets by optional prefix filter.
   */
  list(prefix?: string): Promise<Result<readonly SecretEntry[], SecretsError>>;
}

// ---------------------------------------------------------------------------
// Configuration types
// ---------------------------------------------------------------------------

export type SecretsProviderType = "env" | "vault";

export interface SecretsProviderConfig {
  readonly type: SecretsProviderType;
  readonly vault?: VaultConfig;
}

export interface VaultConfig {
  readonly url: string;
  readonly token: string;
  readonly mountPath: string;
  readonly version: number;
}
