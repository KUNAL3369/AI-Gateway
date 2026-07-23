/**
 * Cache abstractions for AIGateway.
 *
 * Domain modules depend on these interfaces; concrete implementations
 * live in the gateway layer where Redis/SQLite dependencies are managed.
 *
 * This module has zero external dependencies.
 */

// ---------------------------------------------------------------------------
// Cache entry
// ---------------------------------------------------------------------------

export interface CacheEntry<T = unknown> {
  readonly key: string;
  readonly value: T;
  readonly createdAt: number;
  readonly expiresAt: number;
  readonly hitCount: number;
  readonly tags?: readonly string[];
}

export interface CacheSetOptions {
  readonly ttlMs?: number;
  readonly tags?: readonly string[];
}

export interface CacheStats {
  readonly size: number;
  readonly hits: number;
  readonly misses: number;
  readonly evictions: number;
  readonly hitRate: number;
}

// ---------------------------------------------------------------------------
// Cache backend interface
// ---------------------------------------------------------------------------

export interface CacheBackend<T = unknown> {
  readonly name: string;

  /** Get a value by key. Returns undefined on miss. */
  get(key: string): Promise<T | undefined>;

  /** Set a value with optional TTL and tags. */
  set(key: string, value: T, options?: CacheSetOptions): Promise<void>;

  /** Scan for keys matching a glob pattern. Returns all keys if pattern is omitted. */
  keys(pattern?: string): Promise<string[]>;

  /** Delete one or more keys (supports glob patterns). */
  delete(pattern: string): Promise<number>;

  /** Check if a key exists and is not expired. */
  has(key: string): Promise<boolean>;

  /** Clear all entries. */
  clear(): Promise<void>;

  /** Get cache statistics. */
  stats(): Promise<CacheStats>;

  /** Close the backend (release resources). */
  close(): Promise<void>;
}

// ---------------------------------------------------------------------------
// Response cache entry
// ---------------------------------------------------------------------------

export interface CachedResponse {
  readonly body: string;
  readonly contentType: string;
  readonly statusCode: number;
  readonly model: string;
  readonly cachedAt: string;
  readonly expiresAt: string;
  readonly hitCount: number;
}

export interface ResponseCache {
  /** Generate a cache key from model + messages + params. */
  generateKey(model: string, messages: unknown[], params?: Record<string, unknown>): string;

  /** Try to get a cached response. Returns undefined on miss. */
  get(key: string): Promise<CachedResponse | undefined>;

  /** Store a response in cache. */
  set(key: string, response: Omit<CachedResponse, "cachedAt" | "expiresAt" | "hitCount">, ttlMs?: number): Promise<void>;

  /** Invalidate cache entries by tag pattern. */
  invalidate(pattern: string): Promise<number>;

  /** Get cache statistics. */
  stats(): Promise<CacheStats>;

  /** Close the cache backend. */
  close(): Promise<void>;
}

// ---------------------------------------------------------------------------
// Noop implementations
// ---------------------------------------------------------------------------

export class NoopCacheBackend<T = unknown> implements CacheBackend<T> {
  public readonly name = "noop";

  public async get(_key: string): Promise<T | undefined> {
    return undefined;
  }

  public async keys(_pattern?: string): Promise<string[]> {
    return [];
  }

  public async set(_key: string, _value: T, _options?: CacheSetOptions): Promise<void> {
    // no-op
  }

  public async delete(_pattern: string): Promise<number> {
    return 0;
  }

  public async has(_key: string): Promise<boolean> {
    return false;
  }

  public async clear(): Promise<void> {
    // no-op
  }

  public async stats(): Promise<CacheStats> {
    return { size: 0, hits: 0, misses: 0, evictions: 0, hitRate: 0 };
  }

  public async close(): Promise<void> {
    // no-op
  }
}

export class NoopResponseCache implements ResponseCache {
  public generateKey(model: string, messages: unknown[], params?: Record<string, unknown>): string {
    return `${model}:${JSON.stringify(messages)}:${JSON.stringify(params ?? {})}`;
  }

  public async get(_key: string): Promise<CachedResponse | undefined> {
    return undefined;
  }

  public async set(_key: string, _response: Omit<CachedResponse, "cachedAt" | "expiresAt" | "hitCount">, _ttlMs?: number): Promise<void> {
    // no-op
  }

  public async invalidate(_pattern: string): Promise<number> {
    return 0;
  }

  public async stats(): Promise<CacheStats> {
    return { size: 0, hits: 0, misses: 0, evictions: 0, hitRate: 0 };
  }

  public async close(): Promise<void> {
    // no-op
  }
}
