/**
 * Redis client utility for AIGateway.
 *
 * Wraps ioredis with connection management, retry logic,
 * and key prefix isolation.
 */

import { Redis } from "ioredis";

// ---------------------------------------------------------------------------
// Config (used by createRedisClient factory)
// ---------------------------------------------------------------------------

export interface RedisConfig {
  readonly host?: string | undefined;
  readonly port?: number | undefined;
  readonly password?: string | undefined;
  readonly tls?: boolean | undefined;
  readonly keyPrefix?: string | undefined;
}

export interface RedisClientOptions {
  readonly host?: string | undefined;
  readonly port?: number | undefined;
  readonly password?: string | undefined;
  readonly tls?: boolean | undefined;
  readonly keyPrefix?: string | undefined;
  readonly connectTimeout?: number | undefined;
  readonly maxRetries?: number | undefined;
  readonly retryMinDelay?: number | undefined;
  readonly retryMaxDelay?: number | undefined;
  readonly enableOfflineQueue?: boolean | undefined;
  readonly lazyConnect?: boolean | undefined;
}

export class RedisClient {
  private readonly client: Redis;
  private readonly options: RedisClientOptions;
  private isConnected = false;

  public constructor(options: RedisClientOptions = {}) {
    this.options = options;
    this.client = new Redis({
      host: options.host ?? "localhost",
      port: options.port ?? 6379,
      password: options.password,
      keyPrefix: options.keyPrefix ?? "aigateway:",
      connectTimeout: options.connectTimeout ?? 10000,
      enableOfflineQueue: options.enableOfflineQueue ?? true,
      lazyConnect: options.lazyConnect ?? true,
      retryStrategy: (attempts: number) => {
        const maxRetries = options.maxRetries ?? 10;
        if (attempts > maxRetries) {
          return null; // Stop retrying
        }
        const minDelay = options.retryMinDelay ?? 100;
        const maxDelay = options.retryMaxDelay ?? 3000;
        const delay = Math.min(minDelay * Math.pow(2, attempts), maxDelay);
        return Math.floor(delay + Math.random() * 100);
      },
      tls: options.tls ? {} : undefined
    });

    this.client.on("connect", () => {
      this.isConnected = true;
    });

    this.client.on("close", () => {
      this.isConnected = false;
    });

    this.client.on("error", (_error: Error) => {
      // Errors are handled by the retry strategy
      // Logging is the caller's responsibility
    });
  }

  /**
   * Connect to Redis (if lazyConnect is true).
   */
  public async connect(): Promise<void> {
    if (!this.isConnected) {
      await this.client.connect();
    }
  }

  /**
   * Check if connected to Redis.
   */
  public get connected(): boolean {
    return this.isConnected && this.client.status === "ready";
  }

  /**
   * Get the underlying ioredis instance for direct operations.
   */
  public get raw(): Redis {
    return this.client;
  }

  // ---------------------------------------------------------------------------
  // String operations
  // ---------------------------------------------------------------------------

  public async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  public async set(key: string, value: string, ttlMs?: number): Promise<void> {
    if (ttlMs !== undefined) {
      await this.client.set(key, value, "PX", ttlMs);
    } else {
      await this.client.set(key, value);
    }
  }

  public async del(...keys: string[]): Promise<number> {
    return this.client.del(...keys);
  }

  public async incr(key: string): Promise<number> {
    return this.client.incr(key);
  }

  public async expire(key: string, seconds: number): Promise<boolean> {
    const result = await this.client.expire(key, seconds);
    return result === 1;
  }

  public async pttl(key: string): Promise<number> {
    return this.client.pttl(key);
  }

  public async ttl(key: string): Promise<number> {
    return this.client.ttl(key);
  }

  public async exists(...keys: string[]): Promise<number> {
    return this.client.exists(...keys);
  }

  // ---------------------------------------------------------------------------
  // Hash operations
  // ---------------------------------------------------------------------------

  public async hget(key: string, field: string): Promise<string | null> {
    return this.client.hget(key, field);
  }

  public async hset(key: string, field: string, value: string): Promise<void> {
    await this.client.hset(key, field, value);
  }

  public async hgetall(key: string): Promise<Record<string, string>> {
    return this.client.hgetall(key);
  }

  public async hdel(key: string, ...fields: string[]): Promise<number> {
    return this.client.hdel(key, ...fields);
  }

  // ---------------------------------------------------------------------------
  // Set operations
  // ---------------------------------------------------------------------------

  public async sadd(key: string, ...members: string[]): Promise<number> {
    return this.client.sadd(key, ...members);
  }

  public async srem(key: string, ...members: string[]): Promise<number> {
    return this.client.srem(key, ...members);
  }

  public async smembers(key: string): Promise<string[]> {
    return this.client.smembers(key);
  }

  public async scard(key: string): Promise<number> {
    return this.client.scard(key);
  }

  // ---------------------------------------------------------------------------
  // List operations
  // ---------------------------------------------------------------------------

  public async lpush(key: string, ...values: string[]): Promise<number> {
    return this.client.lpush(key, ...values);
  }

  public async rpush(key: string, ...values: string[]): Promise<number> {
    return this.client.rpush(key, ...values);
  }

  public async lrange(key: string, start: number, stop: number): Promise<string[]> {
    return this.client.lrange(key, start, stop);
  }

  public async ltrim(key: string, start: number, stop: number): Promise<void> {
    await this.client.ltrim(key, start, stop);
  }

  // ---------------------------------------------------------------------------
  // Key operations
  // ---------------------------------------------------------------------------

  public async keys(pattern: string): Promise<string[]> {
    return this.client.keys(pattern);
  }

  public async scan(cursor: number, match?: string, count?: number): Promise<[string, string[]]> {
    const args: (string | number)[] = [cursor, "MATCH", match ?? "*"];
    if (count !== undefined) {
      args.push("COUNT", count);
    }
    const result = await (this.client as unknown as { scan: (...args: unknown[]) => Promise<[string, string[]]> }).scan(...args);
    return [result[0], result[1]];
  }

  // ---------------------------------------------------------------------------
  // Lua script execution
  // ---------------------------------------------------------------------------

  public async eval(
    script: string,
    keys: string[],
    args: (string | number)[]
  ): Promise<unknown> {
    return this.client.eval(script, keys.length, ...keys, ...args);
  }

  // ---------------------------------------------------------------------------
  // Pipeline / batch
  // ---------------------------------------------------------------------------

  public pipeline(): ReturnType<Redis["pipeline"]> {
    return this.client.pipeline();
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  public async ping(): Promise<boolean> {
    try {
      const result = await this.client.ping();
      return result === "PONG";
    } catch {
      return false;
    }
  }

  public async flush(): Promise<void> {
    await this.client.flushdb();
  }

  public async quit(): Promise<void> {
    this.isConnected = false;
    await this.client.quit();
  }
}

/**
 * Create a RedisClient from a config.
 */
export function createRedisClient(config?: RedisConfig): RedisClient {
  if (config === undefined) {
    return new RedisClient();
  }

  const options: RedisClientOptions = {
    ...(config.host !== undefined ? { host: config.host } : {}),
    ...(config.port !== undefined ? { port: config.port } : {}),
    ...(config.password !== undefined ? { password: config.password } : {}),
    ...(config.tls !== undefined ? { tls: config.tls } : {}),
    ...(config.keyPrefix !== undefined ? { keyPrefix: config.keyPrefix } : {})
  };

  return new RedisClient(options);
}
