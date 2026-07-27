import type {
  AIGatewayClientOptions,
  ChatCompleteRequest,
  ChatCompleteResponse,
  EmbeddingRequest,
  EmbeddingResponse,
  ModelListResponse,
  StreamChunk,
  GatewayError,
  ApiResponse,
  ProviderInfo,
  ProviderListResponse,
  AccountInfo,
  AccountListResponse,
  ApiKeyInfo,
  ApiKeyListResponse,
  ApiKeyCreateResponse,
  GatewayMetrics,
  HealthStatus,
  PluginInfo,
  PluginListResponse,
  TenantInfo,
  TenantListResponse,
  AuditEntry,
  AuditListResponse,
  GatewayConfig,
} from "./types.js";

export class AIGatewayClient {
  private readonly baseUrl: string;
  private readonly apiKey: string | undefined;
  private readonly timeout: number;
  private readonly maxRetries: number;

  public constructor(options: AIGatewayClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.apiKey = options.apiKey;
    this.timeout = options.timeout ?? 30_000;
    this.maxRetries = options.maxRetries ?? 3;
  }

  public readonly chat = {
    complete: async (
      request: ChatCompleteRequest
    ): Promise<ChatCompleteResponse> => {
      return this.request<ChatCompleteResponse>("/v1/chat/completions", {
        ...request,
        stream: false,
      });
    },

    stream: async function* (
      this: AIGatewayClient,
      request: ChatCompleteRequest
    ): AsyncGenerator<StreamChunk> {
      const response = await this.rawRequest("/v1/chat/completions", {
        ...request,
        stream: true,
      });

      if (!response.ok) {
        throw await this.parseError(response);
      }

      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error("No response body");
      }

      const decoder = new TextDecoder();
      let buffer = "";

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            if (line.startsWith("data: ")) {
              const data = line.slice(6).trim();
              if (data === "[DONE]") return;
              try {
                yield JSON.parse(data) as StreamChunk;
              } catch {
                // Skip malformed chunks
              }
            }
          }
        }
      } finally {
        reader.releaseLock();
      }
    },
  };

  public async embeddings(
    request: EmbeddingRequest
  ): Promise<EmbeddingResponse> {
    return this.request<EmbeddingResponse>("/v1/embeddings", request);
  }

  public async models(): Promise<ModelListResponse> {
    return this.request<ModelListResponse>("/v1/models", undefined, "GET");
  }

  // -------------------------------------------------------------------------
  // Management API — Providers
  // -------------------------------------------------------------------------

  public readonly providers = {
    list: async (): Promise<ProviderListResponse> => {
      return this.request<ProviderListResponse>("/providers", undefined, "GET");
    },

    get: async (id: string): Promise<ApiResponse<ProviderInfo>> => {
      return this.request<ApiResponse<ProviderInfo>>(`/providers/${id}`, undefined, "GET");
    },

    enable: async (id: string): Promise<ApiResponse> => {
      return this.request<ApiResponse>(`/providers/${id}/enable`);
    },

    disable: async (id: string): Promise<ApiResponse> => {
      return this.request<ApiResponse>(`/providers/${id}/disable`);
    },
  };

  // -------------------------------------------------------------------------
  // Management API — Accounts
  // -------------------------------------------------------------------------

  public readonly accounts = {
    list: async (): Promise<AccountListResponse> => {
      return this.request<AccountListResponse>("/accounts", undefined, "GET");
    },

    get: async (id: string): Promise<ApiResponse<AccountInfo>> => {
      return this.request<ApiResponse<AccountInfo>>(`/accounts/${id}`, undefined, "GET");
    },
  };

  // -------------------------------------------------------------------------
  // Management API — API Keys
  // -------------------------------------------------------------------------

  public readonly apiKeys = {
    list: async (): Promise<ApiKeyListResponse> => {
      return this.request<ApiKeyListResponse>("/api-keys", undefined, "GET");
    },

    create: async (name: string): Promise<ApiKeyCreateResponse> => {
      return this.request<ApiKeyCreateResponse>("/api-keys", { name });
    },

    revoke: async (id: string): Promise<ApiResponse> => {
      return this.request<ApiResponse>(`/api-keys/${id}/revoke`);
    },
  };

  // -------------------------------------------------------------------------
  // Management API — Metrics
  // -------------------------------------------------------------------------

  public async metrics(): Promise<GatewayMetrics> {
    return this.request<GatewayMetrics>("/metrics", undefined, "GET");
  }

  // -------------------------------------------------------------------------
  // Management API — Health
  // -------------------------------------------------------------------------

  public async health(): Promise<HealthStatus> {
    return this.request<HealthStatus>("/healthz", undefined, "GET");
  }

  public async ready(): Promise<boolean> {
    try {
      const response = await this.rawRequest("/readyz", undefined, "GET");
      return response.ok;
    } catch {
      return false;
    }
  }

  // -------------------------------------------------------------------------
  // Management API — Plugins
  // -------------------------------------------------------------------------

  public readonly plugins = {
    list: async (): Promise<PluginListResponse> => {
      return this.request<PluginListResponse>("/plugins", undefined, "GET");
    },

    get: async (id: string): Promise<ApiResponse<PluginInfo>> => {
      return this.request<ApiResponse<PluginInfo>>(`/plugins/${id}`, undefined, "GET");
    },

    health: async (id: string): Promise<ApiResponse> => {
      return this.request<ApiResponse>(`/plugins/${id}/health`, undefined, "GET");
    },

    reload: async (id: string): Promise<ApiResponse> => {
      return this.request<ApiResponse>(`/plugins/${id}/reload`);
    },

    remove: async (id: string): Promise<ApiResponse> => {
      return this.request<ApiResponse>(`/plugins/${id}`, undefined, "DELETE");
    },
  };

  // -------------------------------------------------------------------------
  // Management API — Tenants
  // -------------------------------------------------------------------------

  public readonly tenants = {
    list: async (): Promise<TenantListResponse> => {
      return this.request<TenantListResponse>("/tenants", undefined, "GET");
    },

    get: async (id: string): Promise<ApiResponse<TenantInfo>> => {
      return this.request<ApiResponse<TenantInfo>>(`/tenants/${id}`, undefined, "GET");
    },
  };

  // -------------------------------------------------------------------------
  // Management API — Audit
  // -------------------------------------------------------------------------

  public async audit(options?: { limit?: number; type?: string }): Promise<AuditListResponse> {
    const params = new URLSearchParams();
    if (options?.limit !== undefined) params.set("limit", String(options.limit));
    if (options?.type !== undefined) params.set("type", options.type);
    const query = params.toString();
    return this.request<AuditListResponse>(`/audit${query !== "" ? `?${query}` : ""}`, undefined, "GET");
  }

  // -------------------------------------------------------------------------
  // Management API — Config
  // -------------------------------------------------------------------------

  public async config(): Promise<GatewayConfig> {
    return this.request<GatewayConfig>("/config", undefined, "GET");
  }

  // -------------------------------------------------------------------------
  // Internal
  // -------------------------------------------------------------------------

  private async request<T>(
    path: string,
    body?: unknown,
    method: string = "POST"
  ): Promise<T> {
    let lastError: GatewayError | undefined;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const response = await this.rawRequest(path, body, method);

        if (response.status === 429) {
          const retryAfter = response.headers.get("retry-after");
          const delayMs = retryAfter
            ? parseInt(retryAfter, 10) * 1000
            : Math.min(1000 * 2 ** attempt, 30_000);
          await sleep(delayMs);
          continue;
        }

        if (!response.ok) {
          throw await this.parseError(response);
        }

        return (await response.json()) as T;
      } catch (error) {
        if (isGatewayError(error)) {
          lastError = error;
          if (error.status >= 500 && attempt < this.maxRetries) {
            await sleep(Math.min(1000 * 2 ** attempt, 30_000));
            continue;
          }
        }
        throw error;
      }
    }

    throw lastError ?? new Error("Max retries exceeded");
  }

  private async rawRequest(
    path: string,
    body: unknown,
    method: string = "POST"
  ): Promise<Response> {
    const headers: Record<string, string> = {
      "content-type": "application/json",
    };

    if (this.apiKey !== undefined) {
      headers["authorization"] = `Bearer ${this.apiKey}`;
    }

    const init: RequestInit = {
      method,
      headers,
      signal: AbortSignal.timeout(this.timeout),
    };

    if (body !== undefined && method !== "GET") {
      init.body = JSON.stringify(body);
    }

    return fetch(`${this.baseUrl}${path}`, init);
  }

  private async parseError(response: Response): Promise<GatewayError> {
    try {
      const body = (await response.json()) as Record<string, unknown>;
      return {
        status: response.status,
        message: (body["message"] as string) ?? response.statusText,
        code: body["code"] as string | undefined,
      };
    } catch {
      return {
        status: response.status,
        message: response.statusText,
      };
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isGatewayError(error: unknown): error is GatewayError {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    "message" in error
  );
}
