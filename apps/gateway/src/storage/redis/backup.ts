/**
 * Redis backup manager.
 *
 * Uses Redis BGSAVE for point-in-time snapshots.
 */

import { RedisClient } from "./client.js";

export class RedisBackupManager {
  private readonly client: RedisClient;

  public constructor(client: RedisClient) {
    this.client = client;
  }

  /**
   * Trigger a background save (BGSAVE).
   */
  public async backup(): Promise<void> {
    await this.client.raw.bgsave();
  }

  /**
   * Get Redis persistence info.
   */
  public async info(): Promise<Record<string, string>> {
    const raw = await this.client.raw.info("persistence");
    const result: Record<string, string> = {};

    for (const line of raw.split("\r\n")) {
      const colonIndex = line.indexOf(":");
      if (colonIndex > 0) {
        const key = line.slice(0, colonIndex);
        const value = line.slice(colonIndex + 1);
        result[key] = value;
      }
    }

    return result;
  }
}

/**
 * Create a Redis backup manager.
 */
export function createRedisBackupManager(client: RedisClient): RedisBackupManager {
  return new RedisBackupManager(client);
}
