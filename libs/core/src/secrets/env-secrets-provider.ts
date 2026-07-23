/**
 * Environment-variable backed secrets provider.
 *
 * Uses process.env as the underlying store. Suitable for local development
 * and environments where secrets are injected as environment variables.
 */

import type { Result } from "@aigateway/shared";
import type { SecretEntry, SecretsError, SecretsProvider } from "./types.js";
import { secretsError, createSecretEntry } from "./types.js";

export class EnvSecretsProvider implements SecretsProvider {
  /**
   * Retrieve a secret by key from process.env.
   */
  public async get(key: string): Promise<Result<SecretEntry | undefined, SecretsError>> {
    if (key.length === 0) {
      return { ok: false, error: secretsError("KEY_INVALID", "Key must not be empty") };
    }

    try {
      const value = process.env[key];
      if (value === undefined) {
        return { ok: true, value: undefined };
      }

      return {
        ok: true,
        value: createSecretEntry(
          key,
          value,
          1,
          new Date(),
          new Date()
        )
      };
    } catch (err: unknown) {
      return {
        ok: false,
        error: secretsError("PROVIDER_CONNECTION_FAILED", `Failed to read env key "${key}"`, err)
      };
    }
  }

  /**
   * Store a secret in process.env.
   */
  public async set(key: string, value: string): Promise<Result<SecretEntry, SecretsError>> {
    if (key.length === 0) {
      return { ok: false, error: secretsError("KEY_INVALID", "Key must not be empty") };
    }
    if (value.length === 0) {
      return { ok: false, error: secretsError("VALUE_INVALID", "Value must not be empty") };
    }

    try {
      process.env[key] = value;

      return {
        ok: true,
        value: createSecretEntry(key, value, 1, new Date(), new Date())
      };
    } catch (err: unknown) {
      return {
        ok: false,
        error: secretsError("SET_FAILED", `Failed to set env key "${key}"`, err)
      };
    }
  }

  /**
   * Rotate a secret by re-setting the current value.
   * For env-backed secrets this is a no-op version bump.
   */
  public async rotate(key: string): Promise<Result<SecretEntry, SecretsError>> {
    if (key.length === 0) {
      return { ok: false, error: secretsError("KEY_INVALID", "Key must not be empty") };
    }

    const currentResult = await this.get(key);
    if (!currentResult.ok) {
      return currentResult;
    }

    if (currentResult.value === undefined) {
      return {
        ok: false,
        error: secretsError("SECRET_NOT_FOUND", `Cannot rotate: key "${key}" not found`)
      };
    }

    try {
      const now = new Date();
      const entry = createSecretEntry(
        currentResult.value.key,
        currentResult.value.value,
        currentResult.value.version + 1,
        currentResult.value.createdAt,
        now
      );

      return { ok: true, value: entry };
    } catch (err: unknown) {
      return {
        ok: false,
        error: secretsError("ROTATION_FAILED", `Failed to rotate key "${key}"`, err)
      };
    }
  }

  /**
   * List secrets from process.env, optionally filtered by prefix.
   */
  public async list(prefix?: string): Promise<Result<readonly SecretEntry[], SecretsError>> {
    try {
      const now = new Date();
      const entries: SecretEntry[] = [];

      for (const [key, value] of Object.entries(process.env)) {
        if (prefix !== undefined && !key.startsWith(prefix)) {
          continue;
        }
        if (value !== undefined) {
          entries.push(createSecretEntry(key, value, 1, now, now));
        }
      }

      return { ok: true, value: Object.freeze(entries) };
    } catch (err: unknown) {
      return {
        ok: false,
        error: secretsError("LIST_FAILED", "Failed to list environment secrets", err)
      };
    }
  }
}
