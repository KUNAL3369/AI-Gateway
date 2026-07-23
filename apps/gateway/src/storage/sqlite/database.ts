/**
 * SQLite database wrapper with migration system.
 *
 * Uses better-sqlite3 (synchronous, native) for fast local persistence.
 * Provides:
 * - Connection management (WAL mode, foreign keys)
 * - Versioned migration system
 * - Prepared statement helpers
 */

import Database from "better-sqlite3";

// ---------------------------------------------------------------------------
// Migration types
// ---------------------------------------------------------------------------

export interface Migration {
  readonly version: number;
  readonly name: string;
  readonly sql: string;
}

// ---------------------------------------------------------------------------
// Database wrapper
// ---------------------------------------------------------------------------

export interface SqliteDatabaseOptions {
  /** Path to the SQLite database file. ":memory:" for in-memory. */
  readonly dbPath: string;
  /** Whether to run migrations on open. Default: true. */
  readonly runMigrations?: boolean;
  /** Enable WAL mode. Default: true. */
  readonly walMode?: boolean;
}

export class SqliteDatabase {
  private readonly db: Database.Database;
  private readonly options: SqliteDatabaseOptions;
  private readonly migrations: Migration[] = [];
  private isClosed = false;

  public constructor(options: SqliteDatabaseOptions) {
    this.options = options;

    this.db = new Database(options.dbPath);

    // Enable WAL mode for better concurrent read performance
    if (options.walMode !== false) {
      this.db.pragma("journal_mode = WAL");
    }

    // Enable foreign keys
    this.db.pragma("foreign_keys = ON");

    // Create the migrations tracking table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS _migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);

    // Register built-in migrations
    this.registerMigrations();

    // Run migrations if requested
    if (options.runMigrations !== false) {
      this.migrate();
    }
  }

  /**
   * Execute a SQL statement (no return value).
   */
  public exec(sql: string): void {
    this.assertOpen();
    this.db.exec(sql);
  }

  /**
   * Prepare a statement for repeated execution.
   */
  public prepare<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string
  ): Database.Statement<T> {
    this.assertOpen();
    return this.db.prepare<T>(sql);
  }

  /**
   * Execute a function within a transaction.
   */
  public transaction<T>(fn: () => T): T {
    this.assertOpen();
    return this.db.transaction(fn)();
  }

  /**
   * Get the current database file path.
   */
  public getPath(): string {
    if (this.options.dbPath === ":memory:") {
      return ":memory:";
    }
    return this.db.name;
  }

  /**
   * Get the underlying better-sqlite3 Database instance.
   */
  public getRaw(): Database.Database {
    return this.db;
  }

  /**
   * Close the database connection.
   */
  public close(): void {
    if (this.isClosed) return;
    this.isClosed = true;
    this.db.close();
  }

  /**
   * Check if the database is open.
   */
  public get isOpen(): boolean {
    return !this.isClosed && this.db.open;
  }

  /**
   * Register a migration to be run.
   */
  public registerMigration(version: number, name: string, sql: string): void {
    this.migrations.push({ version, name, sql });
  }

  /**
   * Run all pending migrations.
   */
  public migrate(): void {
    this.assertOpen();

    // Sort migrations by version
    this.migrations.sort((a, b) => a.version - b.version);

    // Get applied versions
    const appliedVersions = new Set<number>(
      (this.db.prepare("SELECT version FROM _migrations").all() as Array<{ version: number }>)
        .map((r) => r.version)
    );

    // Apply pending migrations in a transaction
    const applyMigrations = this.db.transaction(() => {
      for (const migration of this.migrations) {
        if (appliedVersions.has(migration.version)) {
          continue;
        }

        this.db.exec(migration.sql);
        this.db.prepare(
          "INSERT INTO _migrations (version, name) VALUES (?, ?)"
        ).run(migration.version, migration.name);
      }
    });

    applyMigrations();
  }

  /**
   * List all applied migrations.
   */
  public listAppliedMigrations(): Array<{ version: number; name: string; appliedAt: string }> {
    this.assertOpen();
    return this.db.prepare(
      "SELECT version, name, applied_at as appliedAt FROM _migrations ORDER BY version"
    ).all() as Array<{ version: number; name: string; appliedAt: string }>;
  }

  // ---------------------------------------------------------------------------
  // Private
  // ---------------------------------------------------------------------------

  private assertOpen(): void {
    if (this.isClosed || !this.db.open) {
      throw new Error("SQLite database is closed");
    }
  }

  private registerMigrations(): void {
    // Migration 1: Initial schema
    this.registerMigration(1, "initial_schema", `
      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        event_type TEXT NOT NULL,
        identity_id TEXT,
        action TEXT NOT NULL,
        resource TEXT NOT NULL,
        outcome TEXT NOT NULL CHECK (outcome IN ('success', 'failure')),
        details TEXT,
        timestamp TEXT NOT NULL
      );

      CREATE INDEX idx_audit_logs_event_type ON audit_logs(event_type);
      CREATE INDEX idx_audit_logs_identity_id ON audit_logs(identity_id);
      CREATE INDEX idx_audit_logs_timestamp ON audit_logs(timestamp);
      CREATE INDEX idx_audit_logs_outcome ON audit_logs(outcome);

      CREATE TABLE IF NOT EXISTS quota_usage (
        id TEXT PRIMARY KEY,
        scope TEXT NOT NULL,
        scope_id TEXT,
        window TEXT NOT NULL CHECK (window IN ('daily', 'monthly')),
        window_start TEXT NOT NULL,
        window_end TEXT NOT NULL,
        current_value INTEGER NOT NULL DEFAULT 0,
        max_value INTEGER NOT NULL
      );

      CREATE INDEX idx_quota_usage_scope ON quota_usage(scope, scope_id);
      CREATE INDEX idx_quota_usage_window ON quota_usage(window_start, window_end);

      CREATE TABLE IF NOT EXISTS runtime_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS cache_entries (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        content_type TEXT DEFAULT '',
        model TEXT DEFAULT '',
        status_code INTEGER DEFAULT 200,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        hit_count INTEGER NOT NULL DEFAULT 0,
        tags TEXT DEFAULT '[]'
      );

      CREATE INDEX idx_cache_expires_at ON cache_entries(expires_at);
      CREATE INDEX idx_cache_tags ON cache_entries(tags);

      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        provider_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cooldown', 'disabled', 'error')),
        enabled INTEGER NOT NULL DEFAULT 1,
        success_count INTEGER NOT NULL DEFAULT 0,
        failure_count INTEGER NOT NULL DEFAULT 0,
        last_used_at TEXT,
        cooldown_until TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX idx_accounts_provider_id ON accounts(provider_id);
      CREATE INDEX idx_accounts_status ON accounts(status);
    `);

    // Migration 2: Add cache tags index
    this.registerMigration(2, "add_cache_tags_index", `
      CREATE INDEX IF NOT EXISTS idx_cache_tags_lookup ON cache_entries(tags);
    `);

    // Migration 3: Add response cache TTL cleanup trigger
    this.registerMigration(3, "add_cache_cleanup_view", `
      CREATE VIEW IF NOT EXISTS expired_cache_entries AS
        SELECT key FROM cache_entries WHERE expires_at <= CAST(strftime('%s', 'now') AS INTEGER) * 1000;
    `);

    // Migration 4: Production storage stores
    this.registerMigration(4, "add_production_stores", `
      CREATE TABLE IF NOT EXISTS api_keys (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        key_hash TEXT NOT NULL UNIQUE,
        preview TEXT NOT NULL,
        roles TEXT NOT NULL DEFAULT '[]',
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_used_at TEXT,
        expires_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys(key_hash);

      CREATE TABLE IF NOT EXISTS metrics_minutes (
        minute_key TEXT PRIMARY KEY,
        total_requests INTEGER NOT NULL DEFAULT 0,
        successful_requests INTEGER NOT NULL DEFAULT 0,
        failed_requests INTEGER NOT NULL DEFAULT 0,
        total_latency_ms INTEGER NOT NULL DEFAULT 0,
        errors_by_provider TEXT NOT NULL DEFAULT '{}',
        latency_by_provider TEXT NOT NULL DEFAULT '{}'
      );

      CREATE TABLE IF NOT EXISTS provider_accounts (
        account_id TEXT PRIMARY KEY,
        provider_id TEXT NOT NULL,
        status TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        success_count INTEGER NOT NULL DEFAULT 0,
        failure_count INTEGER NOT NULL DEFAULT 0,
        last_used_at TEXT,
        cooldown_until TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_pa_provider ON provider_accounts(provider_id);

      CREATE TABLE IF NOT EXISTS provider_health (
        subject_id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        success_count INTEGER NOT NULL DEFAULT 0,
        failure_count INTEGER NOT NULL DEFAULT 0,
        last_success_at TEXT,
        last_failure_at TEXT,
        latency_ms REAL
      );

      CREATE TABLE IF NOT EXISTS provider_circuits (
        subject_id TEXT PRIMARY KEY,
        state TEXT NOT NULL,
        failure_count INTEGER NOT NULL DEFAULT 0,
        opened_at TEXT,
        next_probe_at TEXT
      );

      CREATE TABLE IF NOT EXISTS provider_metrics (
        name TEXT PRIMARY KEY,
        value INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS active_requests (
        request_id TEXT PRIMARY KEY,
        started_at TEXT NOT NULL,
        client TEXT,
        workspace TEXT,
        model TEXT,
        provider_id TEXT,
        account_id TEXT,
        attempt INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_ar_started ON active_requests(started_at);

      CREATE TABLE IF NOT EXISTS config_versions (
        version INTEGER PRIMARY KEY AUTOINCREMENT,
        snapshot TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        applied_by TEXT NOT NULL DEFAULT 'system',
        applied_at TEXT NOT NULL DEFAULT (datetime('now')),
        hash TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_cv_hash ON config_versions(hash);
    `);
  }
}

/**
 * Create a SQLite database with default migrations.
 */
export function createSqliteDatabase(options: SqliteDatabaseOptions): SqliteDatabase {
  return new SqliteDatabase(options);
}
