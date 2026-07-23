export interface ProviderModel {
  readonly id: string;
  readonly displayName?: string;
  readonly capabilities: readonly ProviderCapability[];
}

export type ProviderCapability = "chat" | "embeddings" | "streaming" | "tools";

export interface ChatRequest {
  readonly model: string;
  readonly stream: boolean;
  readonly body: unknown;
}

export interface ChatResponse {
  readonly body: unknown;
}

// ---------------------------------------------------------------------------
// Streaming types
// ---------------------------------------------------------------------------

/**
 * A single line from an SSE stream returned by a provider.
 * For streaming passthrough — the raw SSE text is forwarded to the client
 * without buffering the full response body.
 */
export interface SSELine {
  /** The raw SSE line text (e.g. `data: {...}\n\n`) */
  readonly text: string;
  /** Whether this is the final [DONE] marker */
  readonly done: boolean;
}

/**
 * Response from a streaming chat request.
 * The caller iterates the `stream` async iterable to pipe chunks directly
 * to the client, avoiding full-body buffering.
 */
export interface ChatStreamResponse {
  /** Async iterable of SSE lines from the provider */
  readonly stream: AsyncIterable<SSELine>;
}

export interface EmbeddingRequest {
  readonly model: string;
  readonly body: unknown;
}

export interface EmbeddingResponse {
  readonly body: unknown;
}
