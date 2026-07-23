/**
 * OpenAPI 3.1 specification for the AIGateway API.
 *
 * This module provides the OpenAPI spec as a typed object
 * that can be served at GET /openapi.json.
 */

import type { GatewayConfig } from "@aigateway/core";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface OpenAPISpec {
  readonly openapi: string;
  readonly info: {
    readonly title: string;
    readonly version: string;
    readonly description: string;
  };
  readonly servers: readonly {
    readonly url: string;
    readonly description: string;
  }[];
  readonly paths: Record<string, Record<string, unknown>>;
  readonly components: {
    readonly schemas: Record<string, unknown>;
    readonly securitySchemes?: Record<string, unknown>;
  };
  readonly security?: readonly Record<string, readonly string[]>[];
}

// ---------------------------------------------------------------------------
// Spec builder
// ---------------------------------------------------------------------------

/**
 * Build the OpenAPI 3.1.0 specification for this gateway instance.
 */
export function buildOpenAPISpec(config: GatewayConfig): OpenAPISpec {
  const baseUrl = `http://${config.server.host}:${config.server.port}`;

  return {
    openapi: "3.1.0",
    info: {
      title: "AIGateway API",
      version: "1.0.0",
      description: [
        "OpenAI-compatible API for routing requests to multiple AI providers.",
        "",
        "This API mirrors the OpenAI REST API so existing OpenAI clients",
        "can be pointed at this gateway with zero code changes.",
        "",
        "## Supported Providers",
        ...Object.keys(config.providers)
          .filter((id) => config.providers[id]?.enabled)
          .map((id) => `- ${id}`),
        "",
        "## Authentication",
        "Pass your API key in the `Authorization` header:",
        "`Authorization: Bearer <your-api-key>`"
      ].join("\n")
    },
    servers: [
      {
        url: baseUrl,
        description: "AIGateway instance"
      }
    ],
    paths: {
      "/v1/chat/completions": {
        post: {
          summary: "Create a chat completion",
          operationId: "createChatCompletion",
          tags: ["Chat"],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ChatCompletionRequest" }
              }
            }
          },
          responses: {
            "200": {
              description: "Chat completion response",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ChatCompletionResponse" }
                }
              }
            },
            "401": { description: "Authentication failed" },
            "429": { description: "Rate limit exceeded" },
            "502": { description: "Provider error or no route" }
          },
          "x-streaming": true
        }
      },
      "/v1/embeddings": {
        post: {
          summary: "Create an embedding vector",
          operationId: "createEmbedding",
          tags: ["Embeddings"],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/EmbeddingRequest" }
              }
            }
          },
          responses: {
            "200": {
              description: "Embedding response",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/EmbeddingResponse" }
                }
              }
            },
            "401": { description: "Authentication failed" },
            "502": { description: "Provider error or no route" }
          }
        }
      },
      "/v1/responses": {
        post: {
          summary: "Create a response (OpenAI Responses API)",
          operationId: "createResponse",
          tags: ["Responses"],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ResponsesRequest" }
              }
            }
          },
          responses: {
            "200": {
              description: "Response created",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ResponsesResponse" }
                }
              }
            },
            "401": { description: "Authentication failed" },
            "502": { description: "Provider error or no route" }
          }
        }
      },
      "/v1/models": {
        get: {
          summary: "List available models",
          operationId: "listModels",
          tags: ["Models"],
          responses: {
            "200": {
              description: "List of models",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ModelList" }
                }
              }
            }
          }
        }
      },
      "/health": {
        get: {
          summary: "Health check",
          operationId: "healthCheck",
          tags: ["Management"],
          responses: {
            "200": {
              description: "Service is healthy",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      status: { type: "string", example: "ok" }
                    }
                  }
                }
              }
            }
          }
        }
      },
      "/ready": {
        get: {
          summary: "Readiness check",
          operationId: "readinessCheck",
          tags: ["Management"],
          responses: {
            "200": {
              description: "Service is ready",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      status: { type: "string", example: "ready" }
                    }
                  }
                }
              }
            },
            "503": { description: "Service not ready" }
          }
        }
      },
      "/version": {
        get: {
          summary: "Get version information",
          operationId: "getVersion",
          tags: ["Management"],
          responses: {
            "200": {
              description: "Version info",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/VersionInfo" }
                }
              }
            }
          }
        }
      },
      "/openapi.json": {
        get: {
          summary: "OpenAPI specification",
          operationId: "getOpenAPISpec",
          tags: ["Management"],
          responses: {
            "200": {
              description: "OpenAPI 3.1 specification"
            }
          }
        }
      }
    },
    components: {
      schemas: {
        ChatCompletionRequest: {
          type: "object",
          properties: {
            model: { type: "string", example: "gpt-4" },
            messages: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  role: {
                    type: "string",
                    enum: ["system", "user", "assistant", "tool"]
                  },
                  content: { type: "string" }
                }
              }
            },
            stream: { type: "boolean", default: false },
            temperature: { type: "number", default: 1.0 },
            max_tokens: { type: "integer" },
            top_p: { type: "number", default: 1.0 }
          },
          required: ["model", "messages"]
        },
        ChatCompletionResponse: {
          type: "object",
          properties: {
            id: { type: "string" },
            object: { type: "string", example: "chat.completion" },
            created: { type: "integer" },
            model: { type: "string" },
            choices: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  index: { type: "integer" },
                  message: {
                    type: "object",
                    properties: {
                      role: { type: "string" },
                      content: { type: "string" }
                    }
                  },
                  finish_reason: { type: "string" }
                }
              }
            }
          }
        },
        EmbeddingRequest: {
          type: "object",
          properties: {
            model: { type: "string" },
            input: {
              oneOf: [
                { type: "string" },
                {
                  type: "array",
                  items: { type: "string" }
                }
              ]
            },
            encoding_format: {
              type: "string",
              enum: ["float", "base64"],
              default: "float"
            }
          },
          required: ["model", "input"]
        },
        EmbeddingResponse: {
          type: "object",
          properties: {
            object: { type: "string", example: "list" },
            data: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  object: { type: "string", example: "embedding" },
                  index: { type: "integer" },
                  embedding: {
                    type: "array",
                    items: { type: "number" }
                  }
                }
              }
            },
            model: { type: "string" }
          }
        },
        ResponsesRequest: {
          type: "object",
          properties: {
            model: { type: "string" },
            input: { type: "string" },
            instructions: { type: "string" },
            max_output_tokens: { type: "integer" },
            temperature: { type: "number", default: 1.0 }
          },
          required: ["model", "input"]
        },
        ResponsesResponse: {
          type: "object",
          properties: {
            id: { type: "string" },
            object: { type: "string", example: "response" },
            created: { type: "integer" },
            model: { type: "string" },
            output: { type: "string" }
          }
        },
        ModelList: {
          type: "object",
          properties: {
            object: { type: "string", example: "list" },
            data: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  id: { type: "string" },
                  object: { type: "string", example: "model" },
                  created: { type: "integer" },
                  owned_by: { type: "string" }
                }
              }
            }
          }
        },
        VersionInfo: {
          type: "object",
          properties: {
            version: { type: "string", example: "1.0.0" },
            commit: { type: "string" },
            buildTime: { type: "string" }
          }
        }
      },
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer"
        }
      }
    },
    security: [
      { bearerAuth: [] }
    ]
  };
}
