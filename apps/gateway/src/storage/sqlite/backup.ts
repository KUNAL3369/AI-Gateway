/**
 * SQLite backup manager.
 *
 * Uses better-sqlite3's backup API for safe, atomic backups.
 */

import { SqliteDatabase } from "./database.js";

export class SqliteBackupManager {
  private readonly db: SqliteDatabase;

  public constructor(db: SqliteDatabase) {
    this.db = db;
  }

  /**
   * Create a backup of the database to the specified file path.
   * Uses better-sqlite3's backup API for a consistent snapshot.
   */
  public async backup(destinationPath: string): Promise<void> {
    const raw = this.db.getRaw();

    return new Promise<void>((resolve, reject) => {
      const backup = raw.backup(destinationPath);

      backup
        .then(() => {
          resolve();
        })
        .catch((err: unknown) => {
          reject(err instanceof Error ? err : new Error(String(err)));
        });
    });
  }

  /**
   * Get database file information.
   */
  public info(): { readonly path: string; readonly isOpen: boolean } {
    return {
      path: this.db.getPath(),
      isOpen: this.db.isOpen
    };
  }
}

/**
 * Create a SQLite backup manager.
 */
export function createSqliteBackupManager(db: SqliteDatabase): SqliteBackupManager {
  return new SqliteBackupManager(db);
}
