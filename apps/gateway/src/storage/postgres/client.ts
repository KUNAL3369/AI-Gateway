/**
 * PostgreSQL client wrapper for AIGateway.
 *
 * Wraps pg.Pool with connection management, transaction support,
 * and a versioned migration system.
 */

import { Pool, type PoolClient, type PoolConfig } from "pg";

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export interface PostgresClientOptions {
  readonly host?: string | undefined;
  readonly port?: number | undefined;
  readonly database?: string | undefined;
  readonly user?: string | undefined;
  readonly password?: string | undefined;
  readonly ssl?: boolean | undefined;
  readonly maxConnections?: number | undefined;
}

// ---------------------------------------------------------------------------
// Migration type
// ---------------------------------------------------------------------------

interface Migration {
  readonly version: number;
  readonly name: string;
  readonly sql: string;
}

// ---------------------------------------------------------------------------
// Client wrapper
// ---------------------------------------------------------------------------

export class PostgresClient {
  private readonly pool: Pool;
  private readonly migrations: Migration[] = [];
  private isClosed = false;

  public constructor(options: PostgresClientOptions = {}) {
    const config: PoolConfig = {
      host: options.host ?? "localhost",
      port: options.port ?? 5432,
      database: options.database ?? "aigateway",
      user: options.user ?? "postgres",
      password: options.password,
      max: options.maxConnections ?? 10,
      ssl: options.ssl ? { rejectUnauthorized: false } : undefined
    };

    this.pool = new Pool(config);
    this.registerMigrations();
  }

  /**
   * Connect to the database and run migrations.
   */
  public async connect(): Promise<void> {
    // Test connection
    const client = await this.pool.connect();
    client.release();

    // Run migrations
    await this.migrate();
  }

  /**
   * Execute a function within a transaction.
   */
  public async transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }

  /**
   * Execute a parameterized query returning multiple rows.
   */
  public async query<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<T[]> {
    const result = await this.pool.query(sql, params);
    return result.rows as T[];
  }

  /**
   * Execute a parameterized query returning a single row.
   */
  public async queryOne<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<T | null> {
    const result = await this.pool.query(sql, params);
    return (result.rows[0] as T | undefined) ?? null;
  }

  /**
   * Execute a statement with no return value.
   */
  public async execute(sql: string, params?: unknown[]): Promise<void> {
    await this.pool.query(sql, params);
  }

  /**
   * Get the underlying pool for advanced usage.
   */
  public getPool(): Pool {
    return this.pool;
  }

  /**
   * Close the connection pool.
   */
  public async close(): Promise<void> {
    if (this.isClosed) return;
    this.isClosed = true;
    await this.pool.end();
  }

  // ---------------------------------------------------------------------------
  // Migrations
  // ---------------------------------------------------------------------------

  private async migrate(): Promise<void> {
    // Create migrations table
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS _migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    // Get applied versions
    const applied = await this.pool.query<{ version: number }>(
      "SELECT version FROM _migrations"
    );
    const appliedVersions = new Set(applied.rows.map((r) => r.version));

    // Sort and apply pending migrations
    this.migrations.sort((a, b) => a.version - b.version);

    for (const migration of this.migrations) {
      if (appliedVersions.has(migration.version)) continue;

      await this.transaction(async (client) => {
        await client.query(migration.sql);
        await client.query(
          "INSERT INTO _migrations (version, name) VALUES ($1, $2)",
          [migration.version, migration.name]
        );
      });
    }
  }

  private registerMigrations(): void {
    // Migration 1: Production storage tables
    this.registerMigration(1, "add_production_stores", `
      CREATE TABLE IF NOT EXISTS api_keys (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        key_hash TEXT NOT NULL UNIQUE,
        preview TEXT NOT NULL,
        roles JSONB NOT NULL DEFAULT '[]',
        enabled BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_used_at TIMESTAMPTZ,
        expires_at TIMESTAMPTZ
      );

      CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys(key_hash);

      CREATE TABLE IF NOT EXISTS metrics_minutes (
        minute_key TEXT PRIMARY KEY,
        total_requests INTEGER NOT NULL DEFAULT 0,
        successful_requests INTEGER NOT NULL DEFAULT 0,
        failed_requests INTEGER NOT NULL DEFAULT 0,
        total_latency_ms BIGINT NOT NULL DEFAULT 0,
        errors_by_provider JSONB NOT NULL DEFAULT '{}',
        latency_by_provider JSONB NOT NULL DEFAULT '{}'
      );

      CREATE TABLE IF NOT EXISTS provider_accounts (
        account_id TEXT PRIMARY KEY,
        provider_id TEXT NOT NULL,
        status TEXT NOT NULL,
        enabled BOOLEAN NOT NULL DEFAULT true,
        success_count INTEGER NOT NULL DEFAULT 0,
        failure_count INTEGER NOT NULL DEFAULT 0,
        last_used_at TIMESTAMPTZ,
        cooldown_until TIMESTAMPTZ
      );

      CREATE INDEX IF NOT EXISTS idx_pa_provider ON provider_accounts(provider_id);

      CREATE TABLE IF NOT EXISTS provider_health (
        subject_id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        success_count INTEGER NOT NULL DEFAULT 0,
        failure_count INTEGER NOT NULL DEFAULT 0,
        last_success_at TIMESTAMPTZ,
        last_failure_at TIMESTAMPTZ,
        latency_ms DOUBLE PRECISION
      );

      CREATE TABLE IF NOT EXISTS provider_circuits (
        subject_id TEXT PRIMARY KEY,
        state TEXT NOT NULL,
        failure_count INTEGER NOT NULL DEFAULT 0,
        opened_at TIMESTAMPTZ,
        next_probe_at TIMESTAMPTZ
      );

      CREATE TABLE IF NOT EXISTS provider_metrics (
        name TEXT PRIMARY KEY,
        value BIGINT NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS active_requests (
        request_id TEXT PRIMARY KEY,
        started_at TIMESTAMPTZ NOT NULL,
        client TEXT,
        workspace TEXT,
        model TEXT,
        provider_id TEXT,
        account_id TEXT,
        attempt INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_ar_started ON active_requests(started_at);

      CREATE TABLE IF NOT EXISTS config_versions (
        version SERIAL PRIMARY KEY,
        snapshot JSONB NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        applied_by TEXT NOT NULL DEFAULT 'system',
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        hash TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_cv_hash ON config_versions(hash);
    `);
  }

  private registerMigration(version: number, name: string, sql: string): void {
    this.migrations.push({ version, name, sql });
  }
}

/**
 * Create a PostgreSQL client.
 */
export function createPostgresClient(options: PostgresClientOptions = {}): PostgresClient {
  return new PostgresClient(options);
}
