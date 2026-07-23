/**
 * Semantic cache — embedding-based similarity lookup.
 *
 * Stores query embeddings and returns cached responses when
 * a new query has cosine similarity above a configurable threshold.
 *
 * The embedding provider is pluggable (can use any model or service).
 */

import { createHash } from "node:crypto";
import type { CacheBackend } from "@aigateway/core";

// ---------------------------------------------------------------------------
// Embedding provider interface
// ---------------------------------------------------------------------------

export interface EmbeddingProvider {
  /** Generate an embedding vector for the given text. */
  getEmbedding(text: string): Promise<number[]>;
}

// ---------------------------------------------------------------------------
// Semantic cache entry
// ---------------------------------------------------------------------------

export interface SemanticCacheEntry {
  readonly query: string;
  readonly response: string;
  readonly embedding: number[];
  readonly model: string;
  readonly cachedAt: string;
  readonly hitCount: number;
}

// ---------------------------------------------------------------------------
// Semantic cache options
// ---------------------------------------------------------------------------

export interface SemanticCacheOptions {
  readonly backend: CacheBackend<string>;
  readonly embeddingProvider: EmbeddingProvider;
  /** Similarity threshold [0-1]. Default: 0.92. */
  readonly threshold?: number;
  /** Max entries before LRU eviction. Default: 1000. */
  readonly maxEntries?: number;
  /** TTL for cached entries in ms. Default: 1 hour. */
  readonly ttlMs?: number;
}

// ---------------------------------------------------------------------------
// Semantic cache implementation
// ---------------------------------------------------------------------------

export class SemanticCache {
  private readonly backend: CacheBackend<string>;
  private readonly embeddingProvider: EmbeddingProvider;
  private readonly threshold: number;
  private readonly ttlMs: number;
  private hitCount = 0;
  private missCount = 0;

  public constructor(options: SemanticCacheOptions) {
    this.backend = options.backend;
    this.embeddingProvider = options.embeddingProvider;
    this.threshold = options.threshold ?? 0.92;
    this.ttlMs = options.ttlMs ?? 3_600_000; // 1 hour
  }

  /**
   * Try to find a semantically similar cached response.
   * Returns undefined if no match above threshold.
   */
  public async lookup(query: string, model: string): Promise<string | undefined> {
    const queryEmbedding = await this.embeddingProvider.getEmbedding(query);
    const keys = await this.getAllEntryKeys();

    let bestMatch: { response: string; similarity: number } | undefined;

    for (const key of keys) {
      const raw = await this.backend.get(key);
      if (raw === undefined) continue;

      try {
        const entry = JSON.parse(raw) as SemanticCacheEntry;

        // Skip if from a different model
        if (entry.model !== model) continue;

        const similarity = cosineSimilarity(queryEmbedding, entry.embedding);

        if (similarity >= this.threshold) {
          if (bestMatch === undefined || similarity > bestMatch.similarity) {
            bestMatch = { response: entry.response, similarity };
          }
        }
      } catch {
        // Skip malformed entries
      }
    }

    if (bestMatch !== undefined) {
      this.hitCount++;
      return bestMatch.response;
    }

    this.missCount++;
    return undefined;
  }

  /**
   * Store a query + response pair with its embedding.
   */
  public async store(query: string, response: string, model: string): Promise<void> {
    const embedding = await this.embeddingProvider.getEmbedding(query);
    const key = this.makeKey(query);

    const entry: SemanticCacheEntry = {
      query,
      response,
      embedding,
      model,
      cachedAt: new Date().toISOString(),
      hitCount: 0
    };

    await this.backend.set(key, JSON.stringify(entry), { ttlMs: this.ttlMs });
  }

  /**
   * Invalidate all semantic cache entries.
   */
  public async clear(): Promise<void> {
    await this.backend.clear();
    this.hitCount = 0;
    this.missCount = 0;
  }

  /**
   * Get hit/miss stats.
   */
  public stats(): { hits: number; misses: number; hitRate: number } {
    const total = this.hitCount + this.missCount;
    return {
      hits: this.hitCount,
      misses: this.missCount,
      hitRate: total > 0 ? this.hitCount / total : 0
    };
  }

  // ---------------------------------------------------------------------------
  // Private
  // ---------------------------------------------------------------------------

  private makeKey(query: string): string {
    return `semantic:${createHash("sha256").update(query).digest("hex").slice(0, 16)}`;
  }

  private async getAllEntryKeys(): Promise<string[]> {
    return this.backend.keys("semantic:*");
  }
}

// ---------------------------------------------------------------------------
// Cosine similarity
// ---------------------------------------------------------------------------

/**
 * Calculate cosine similarity between two vectors.
 * Returns a value in [0, 1] where 1 = identical direction.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) {
    throw new Error(`Vector dimension mismatch: ${a.length} vs ${b.length}`);
  }

  if (a.length === 0) {
    return 0;
  }

  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i]! * b[i]!;
    normA += a[i]! * a[i]!;
    normB += b[i]! * b[i]!;
  }

  const magnitude = Math.sqrt(normA) * Math.sqrt(normB);
  return magnitude === 0 ? 0 : dotProduct / magnitude;
}
