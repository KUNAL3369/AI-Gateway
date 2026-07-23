import type { RequestContext } from "../request-context.js";
import type { GatewayError } from "../../domain/errors/index.js";
import type {
  ChatRequest,
  ChatResponse,
  ChatStreamResponse,
  EmbeddingRequest,
  EmbeddingResponse,
  ProviderModel
} from "../../domain/provider/index.js";

export interface ProviderPlugin {
  name(): string;
  authenticate(accountRef: string): Promise<ProviderAuthenticationResult>;
  listModels(context: RequestContext): Promise<readonly ProviderModel[]>;
  chat(request: ChatRequest, context: RequestContext): Promise<ChatResponse>;
  embeddings(
    request: EmbeddingRequest,
    context: RequestContext
  ): Promise<EmbeddingResponse>;
  classify(error: unknown, context: RequestContext): GatewayError;

  /**
   * Stream a chat completion as raw SSE lines.
   *
   * Returns an async iterable of SSE lines that can be piped directly
   * to the client without buffering the full response body.
   *
   * If not implemented, the orchestrator falls back to the buffered `chat()` path.
   */
  chatStream?(request: ChatRequest, context: RequestContext): Promise<ChatStreamResponse>;
}

export interface ProviderAuthenticationResult {
  readonly authenticated: boolean;
  readonly reason?: string;
}
