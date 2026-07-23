/**
 * HashiCorp Vault KV v2 secrets provider.
 *
 * Communicates with the Vault HTTP API using undici for secrets storage,
 * retrieval, rotation, and listing.
 */

import { request } from "undici";
import type { Result } from "@aigateway/shared";
import type {
  SecretEntry,
  SecretsError,
  SecretsProvider,
  VaultConfig
} from "./types.js";
import { secretsError, createSecretEntry } from "./types.js";

// ---------------------------------------------------------------------------
// Vault API response shapes (subset)
// ---------------------------------------------------------------------------

interface VaultGetResponse {
  data: {
    data: Record<string, string>;
    metadata: {
      version: number;
      created_time: string;
      deletion_time: string;
    };
  };
}

interface VaultListResponse {
  data: {
    keys: string[];
  };
}

// ---------------------------------------------------------------------------
// VaultSecretsProvider
// ---------------------------------------------------------------------------

export class VaultSecretsProvider implements SecretsProvider {
  private readonly config: VaultConfig;

  public constructor(config: VaultConfig) {
    this.config = Object.freeze({ ...config });
  }

  // ---------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------

  /**
   * Retrieve a secret by key from Vault KV v2.
   */
  public async get(key: string): Promise<Result<SecretEntry | undefined, SecretsError>> {
    if (key.length === 0) {
      return { ok: false, error: secretsError("KEY_INVALID", "Key must not be empty") };
    }

    const url = this.buildUrl(`data/${key}`);

    try {
      const response = await request(url, {
        method: "GET",
        headers: {
          "X-Vault-Token": this.config.token,
          "Content-Type": "application/json"
        }
      });

      if (response.statusCode === 404) {
        return { ok: true, value: undefined };
      }

      if (response.statusCode === 403) {
        return {
          ok: false,
          error: secretsError("PROVIDER_AUTH_FAILED", `Vault denied access for key "${key}"`)
        };
      }

      if (response.statusCode !== 200) {
        return {
          ok: false,
          error: secretsError(
            "PROVIDER_CONNECTION_FAILED",
            `Vault returned status ${response.statusCode} for key "${key}"`
          )
        };
      }

      const body = (await response.body.json()) as VaultGetResponse;
      const secretData = body.data.data;
      const metadata = body.data.metadata;

      // Vault KV v2 stores the actual value under a single key within data.data.
      // Convention: the secret value is stored under the key name itself,
      // or under "value" if a single-value secret.
      const value = secretData[key] ?? secretData["value"] ?? JSON.stringify(secretData);

      return {
        ok: true,
        value: createSecretEntry(
          key,
          value,
          metadata.version,
          new Date(metadata.created_time),
          new Date()
        )
      };
    } catch (err: unknown) {
      return {
        ok: false,
        error: secretsError(
          "PROVIDER_CONNECTION_FAILED",
          `Failed to connect to Vault for key "${key}"`,
          err
        )
      };
    }
  }

  /**
   * Store or update a secret in Vault KV v2.
   */
  public async set(key: string, value: string): Promise<Result<SecretEntry, SecretsError>> {
    if (key.length === 0) {
      return { ok: false, error: secretsError("KEY_INVALID", "Key must not be empty") };
    }
    if (value.length === 0) {
      return { ok: false, error: secretsError("VALUE_INVALID", "Value must not be empty") };
    }

    const url = this.buildUrl(`data/${key}`);

    try {
      const response = await request(url, {
        method: "POST",
        headers: {
          "X-Vault-Token": this.config.token,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ data: { [key]: value } })
      });

      if (response.statusCode === 403) {
        return {
          ok: false,
          error: secretsError("PROVIDER_AUTH_FAILED", `Vault denied write access for key "${key}"`)
        };
      }

      if (response.statusCode !== 200) {
        return {
          ok: false,
          error: secretsError(
            "SET_FAILED",
            `Vault returned status ${response.statusCode} when setting key "${key}"`
          )
        };
      }

      const body = (await response.body.json()) as {
        data: { version: number; created_time: string };
      };

      const now = new Date();
      return {
        ok: true,
        value: createSecretEntry(
          key,
          value,
          body.data.version,
          new Date(body.data.created_time),
          now
        )
      };
    } catch (err: unknown) {
      return {
        ok: false,
        error: secretsError(
          "SET_FAILED",
          `Failed to set key "${key}" in Vault`,
          err
        )
      };
    }
  }

  /**
   * Rotate a secret via Vault's rotate endpoint.
   */
  public async rotate(key: string): Promise<Result<SecretEntry, SecretsError>> {
    if (key.length === 0) {
      return { ok: false, error: secretsError("KEY_INVALID", "Key must not be empty") };
    }

    const url = this.buildUrl(`rotate/${key}`);

    try {
      const response = await request(url, {
        method: "POST",
        headers: {
          "X-Vault-Token": this.config.token,
          "Content-Type": "application/json"
        }
      });

      if (response.statusCode === 404) {
        return {
          ok: false,
          error: secretsError("SECRET_NOT_FOUND", `Key "${key}" not found for rotation`)
        };
      }

      if (response.statusCode === 403) {
        return {
          ok: false,
          error: secretsError("PROVIDER_AUTH_FAILED", `Vault denied rotation access for key "${key}"`)
        };
      }

      if (response.statusCode !== 200 && response.statusCode !== 204) {
        return {
          ok: false,
          error: secretsError(
            "ROTATION_FAILED",
            `Vault returned status ${response.statusCode} when rotating key "${key}"`
          )
        };
      }

      // After rotation, re-fetch the secret to get the new version.
      return this.get(key).then((result) => {
        if (!result.ok) {
          return {
            ok: false,
            error: secretsError(
              "ROTATION_FAILED",
              `Rotation succeeded but re-fetch failed for key "${key}"`,
              result.error
            )
          };
        }
        if (result.value === undefined) {
          return {
            ok: false,
            error: secretsError(
              "ROTATION_FAILED",
              `Rotation succeeded but key "${key}" not found after rotation`
            )
          };
        }
        return { ok: true as const, value: result.value };
      });
    } catch (err: unknown) {
      return {
        ok: false,
        error: secretsError(
          "ROTATION_FAILED",
          `Failed to rotate key "${key}" in Vault`,
          err
        )
      };
    }
  }

  /**
   * List secrets by optional prefix from Vault KV v2.
   */
  public async list(prefix?: string): Promise<Result<readonly SecretEntry[], SecretsError>> {
    const path = prefix !== undefined ? `list/${prefix}` : "list/";

    const url = this.buildUrl(path);

    try {
      const response = await request(url, {
        method: "GET",
        headers: {
          "X-Vault-Token": this.config.token,
          "Content-Type": "application/json"
        }
      });

      if (response.statusCode === 404) {
        return { ok: true, value: [] };
      }

      if (response.statusCode === 403) {
        return {
          ok: false,
          error: secretsError("PROVIDER_AUTH_FAILED", "Vault denied list access")
        };
      }

      if (response.statusCode !== 200) {
        return {
          ok: false,
          error: secretsError(
            "LIST_FAILED",
            `Vault returned status ${response.statusCode} when listing secrets`
          )
        };
      }

      const body = (await response.body.json()) as VaultListResponse;
      const keys = body.data.keys;

      // For list, we return entries with keys only (no values).
      // The consumer should call get() for each key to retrieve the value.
      const now = new Date();
      const entries = keys.map((k) =>
        createSecretEntry(k, "", 0, now, now)
      );

      return { ok: true, value: Object.freeze(entries) };
    } catch (err: unknown) {
      return {
        ok: false,
        error: secretsError("LIST_FAILED", "Failed to list secrets from Vault", err)
      };
    }
  }

  // ---------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------

  private buildUrl(path: string): string {
    const base = this.config.url.replace(/\/+$/, "");
    const mount = this.config.mountPath.replace(/^\/+|\/+$/g, "");
    return `${base}/v1/${mount}/${path}`;
  }
}
