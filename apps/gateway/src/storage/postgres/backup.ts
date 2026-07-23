/**
 * PostgreSQL backup manager.
 *
 * Provides backup and restore operations for PostgreSQL-backed storage.
 *
 * SECURITY: Uses spawn() instead of exec() to prevent command injection.
 * All user-supplied parameters are passed as array arguments, never
 * concatenated into shell strings. File paths and database names are
 * validated before use.
 */

import { spawn } from "child_process";
import { resolve } from "path";

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/** Reject paths that could be used for command injection. */
function validateFilePath(path: string): void {
  if (path.length === 0) {
    throw new Error("File path must not be empty");
  }
  if (/[;&|`$(){}!#]/.test(path)) {
    throw new Error(`File path contains disallowed characters: ${path}`);
  }
}

/** Validate a connection parameter (no shell metacharacters). */
function validateParam(name: string, value: string): void {
  if (value.length === 0) {
    throw new Error(`${name} must not be empty`);
  }
  if (/[;&|`$(){}!#]/.test(value)) {
    throw new Error(`${name} contains disallowed characters: ${value}`);
  }
}

function validatePort(port: number): void {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid port number: ${port}`);
  }
}

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export interface PostgresBackupOptions {
  readonly host?: string | undefined;
  readonly port?: number | undefined;
  readonly database?: string | undefined;
  readonly user?: string | undefined;
  readonly password?: string | undefined;
}

// ---------------------------------------------------------------------------
// Helper: run a command via spawn
// ---------------------------------------------------------------------------

function runCommand(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env }
    });

    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    child.on("close", (code: number | null) => {
      if (code !== 0) {
        reject(new Error(`Command '${command}' exited with code ${code}: ${stderr.trim()}`));
      } else {
        resolve();
      }
    });

    child.on("error", (err: Error) => {
      reject(new Error(`Failed to spawn '${command}': ${err.message}`));
    });
  });
}

// ---------------------------------------------------------------------------
// Backup Manager
// ---------------------------------------------------------------------------

export class PostgresBackupManager {
  private readonly options: PostgresBackupOptions;

  public constructor(options: PostgresBackupOptions = {}) {
    this.options = options;
  }

  /**
   * Create a backup using pg_dump.
   */
  public async backup(destinationPath: string): Promise<void> {
    validateFilePath(destinationPath);
    const resolvedPath = resolve(destinationPath);
    const args = this.buildConnectionArgs();
    args.push("-f", resolvedPath);
    await runCommand("pg_dump", args);
  }

  /**
   * Restore from a backup using pg_restore or psql.
   */
  public async restore(backupPath: string): Promise<void> {
    validateFilePath(backupPath);
    const resolvedPath = resolve(backupPath);
    const dbName = this.options.database ?? "aigateway";

    if (resolvedPath.endsWith(".dump")) {
      const args = this.buildConnectionArgs();
      args.push("-d", dbName, resolvedPath);
      await runCommand("pg_restore", args);
    } else {
      const args = this.buildConnectionArgs();
      args.push("-d", dbName);
      args.push("-f", resolvedPath);
      await runCommand("psql", args);
    }
  }

  /**
   * Create a compressed backup using pg_dump with gzip.
   */
  public async backupCompressed(destinationPath: string): Promise<void> {
    validateFilePath(destinationPath);
    const resolvedPath = resolve(destinationPath);

    return new Promise((resolve, reject) => {
      const pgArgs = this.buildConnectionArgs();
      const pg = spawn("pg_dump", pgArgs, {
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env }
      });
      const gz = spawn("gzip", [], {
        stdio: ["pipe", "pipe", "pipe"],
        env: { ...process.env }
      });

      pg.stdout.pipe(gz.stdin);

      // Write gz output to file
      const { createWriteStream } = require("fs") as typeof import("fs");
      const outStream = createWriteStream(resolvedPath);
      gz.stdout.pipe(outStream);

      let pgStderr = "";
      pg.stderr.on("data", (chunk: Buffer) => { pgStderr += chunk.toString(); });
      let gzStderr = "";
      gz.stderr.on("data", (chunk: Buffer) => { gzStderr += chunk.toString(); });

      gz.on("close", (gzCode: number | null) => {
        pg.on("close", (pgCode: number | null) => {
          if (pgCode !== 0) {
            reject(new Error(`pg_dump exited with code ${pgCode}: ${pgStderr.trim()}`));
          } else if (gzCode !== 0) {
            reject(new Error(`gzip exited with code ${gzCode}: ${gzStderr.trim()}`));
          } else {
            resolve();
          }
        });
      });

      pg.on("error", (err: Error) => reject(new Error(`Failed to spawn pg_dump: ${err.message}`)));
      gz.on("error", (err: Error) => reject(new Error(`Failed to spawn gzip: ${err.message}`)));
    });
  }

  /**
   * Restore from a compressed backup.
   */
  public async restoreCompressed(backupPath: string): Promise<void> {
    validateFilePath(backupPath);
    const resolvedPath = resolve(backupPath);

    return new Promise((resolve, reject) => {
      const gz = spawn("gunzip", ["-c", resolvedPath], {
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env }
      });
      const psqlArgs = this.buildConnectionArgs();
      const psql = spawn("psql", psqlArgs, {
        stdio: ["pipe", "pipe", "pipe"],
        env: { ...process.env }
      });

      gz.stdout.pipe(psql.stdin);

      let gzStderr = "";
      gz.stderr.on("data", (chunk: Buffer) => { gzStderr += chunk.toString(); });
      let psqlStderr = "";
      psql.stderr.on("data", (chunk: Buffer) => { psqlStderr += chunk.toString(); });

      psql.on("close", (psqlCode: number | null) => {
        gz.on("close", (gzCode: number | null) => {
          if (gzCode !== 0) {
            reject(new Error(`gunzip exited with code ${gzCode}: ${gzStderr.trim()}`));
          } else if (psqlCode !== 0) {
            reject(new Error(`psql exited with code ${psqlCode}: ${psqlStderr.trim()}`));
          } else {
            resolve();
          }
        });
      });

      gz.on("error", (err: Error) => reject(new Error(`Failed to spawn gunzip: ${err.message}`)));
      psql.on("error", (err: Error) => reject(new Error(`Failed to spawn psql: ${err.message}`)));
    });
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  /**
   * Build connection arguments as an array (never concatenated into a string).
   */
  private buildConnectionArgs(): string[] {
    const args: string[] = [];

    if (this.options.host !== undefined) {
      validateParam("host", this.options.host);
      args.push("-h", this.options.host);
    }
    if (this.options.port !== undefined) {
      validatePort(this.options.port);
      args.push("-p", String(this.options.port));
    }
    if (this.options.user !== undefined) {
      validateParam("user", this.options.user);
      args.push("-U", this.options.user);
    }
    if (this.options.database !== undefined) {
      validateParam("database", this.options.database);
      args.push("-d", this.options.database);
    }

    return args;
  }
}

/**
 * Create a PostgreSQL backup manager.
 */
export function createPostgresBackupManager(options: PostgresBackupOptions = {}): PostgresBackupManager {
  return new PostgresBackupManager(options);
}
