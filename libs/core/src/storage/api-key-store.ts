/**
 * ApiKeyStore — pluggable interface for API key persistence.
 *
 * Implementations:
 * - InMemoryApiKeyStore: in-memory, lost on restart (default)
 * - SqliteApiKeyStore: persistent, local (apps/gateway)
 * - PostgresApiKeyStore: persistent, shared (apps/gateway)
 * - RedisApiKeyStore: distributed, shared across instances (apps/gateway)
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface StoredApiKey {
  readonly id: string;
  readonly name: string;
  readonly keyHash: string;
  readonly preview: string;
  readonly roles: readonly string[];
  readonly enabled: boolean;
  readonly createdAt: string;
  readonly lastUsedAt?: string | undefined;
  readonly expiresAt?: string | undefined;
}

// ---------------------------------------------------------------------------
// Interface
// ---------------------------------------------------------------------------

export interface ApiKeyStore {
  list(): Promise<readonly StoredApiKey[]> | readonly StoredApiKey[];
  get(id: string): Promise<StoredApiKey | undefined> | StoredApiKey | undefined;
  create(entry: StoredApiKey): Promise<void> | void;
  delete(id: string): Promise<boolean> | boolean;
  update(id: string, updates: Partial<StoredApiKey>): Promise<boolean> | boolean;
  size(): Promise<number> | number;
}

// ---------------------------------------------------------------------------
// In-memory implementation
// ---------------------------------------------------------------------------

export class InMemoryApiKeyStore implements ApiKeyStore {
  private readonly store = new Map<string, StoredApiKey>();

  public constructor(initialEntries?: readonly StoredApiKey[]) {
    if (initialEntries !== undefined) {
      for (const entry of initialEntries) {
        this.store.set(entry.id, entry);
      }
    }
  }

  public list(): readonly StoredApiKey[] {
    return Array.from(this.store.values());
  }

  public get(id: string): StoredApiKey | undefined {
    return this.store.get(id);
  }

  public create(entry: StoredApiKey): void {
    this.store.set(entry.id, entry);
  }

  public delete(id: string): boolean {
    return this.store.delete(id);
  }

  public update(id: string, updates: Partial<StoredApiKey>): boolean {
    const existing = this.store.get(id);
    if (existing === undefined) return false;
    this.store.set(id, { ...existing, ...updates });
    return true;
  }

  public size(): number {
    return this.store.size;
  }
}
