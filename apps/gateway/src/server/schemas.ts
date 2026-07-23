/**
 * JSON Schema definitions for OpenAI-compatible API endpoints.
 *
 * These schemas are used for Fastify route-level validation and
 * OpenAPI spec generation.
 */

// ---------------------------------------------------------------------------
// Chat Completion
// ---------------------------------------------------------------------------

export const chatMessageSchema = {
  type: "object",
  properties: {
    role: {
      type: "string",
      enum: ["system", "user", "assistant", "tool", "function"]
    },
    content: { type: "string" },
    name: { type: "string" },
    tool_calls: {
      type: "array",
      items: { type: "object" }
    },
    tool_call_id: { type: "string" }
  },
  required: ["role", "content"]
} as const;

export const chatCompletionRequestSchema = {
  type: "object",
  properties: {
    model: { type: "string" },
    messages: {
      type: "array",
      items: chatMessageSchema,
      minItems: 1
    },
    stream: { type: "boolean", default: false },
    temperature: { type: "number", default: 1.0, minimum: 0, maximum: 2 },
    max_tokens: { type: "integer", minimum: 1 },
    top_p: { type: "number", default: 1.0, minimum: 0, maximum: 1 },
    frequency_penalty: { type: "number", default: 0, minimum: -2, maximum: 2 },
    presence_penalty: { type: "number", default: 0, minimum: -2, maximum: 2 },
    stop: {
      oneOf: [
        { type: "string" },
        {
          type: "array",
          items: { type: "string" },
          maxItems: 4
        }
      ]
    },
    user: { type: "string" },
    metadata: { type: "object" }
  },
  required: ["model", "messages"]
} as const;

// ---------------------------------------------------------------------------
// Embeddings
// ---------------------------------------------------------------------------

export const embeddingRequestSchema = {
  type: "object",
  properties: {
    model: { type: "string" },
    input: {
      oneOf: [
        { type: "string" },
        {
          type: "array",
          items: { type: "string" },
          minItems: 1
        }
      ]
    },
    encoding_format: {
      type: "string",
      enum: ["float", "base64"],
      default: "float"
    },
    user: { type: "string" }
  },
  required: ["model", "input"]
} as const;

// ---------------------------------------------------------------------------
// Responses API (OpenAI Responses API compatible)
// ---------------------------------------------------------------------------

export const responsesRequestSchema = {
  type: "object",
  properties: {
    model: { type: "string" },
    input: { type: "string" },
    instructions: { type: "string" },
    max_output_tokens: { type: "integer", minimum: 1 },
    temperature: { type: "number", default: 1.0, minimum: 0, maximum: 2 },
    top_p: { type: "number", default: 1.0, minimum: 0, maximum: 1 },
    metadata: { type: "object" }
  },
  required: ["model", "input"]
} as const;
