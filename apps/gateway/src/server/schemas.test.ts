import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  chatMessageSchema,
  chatCompletionRequestSchema,
  embeddingRequestSchema,
  responsesRequestSchema
} from "./schemas.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function validate(schema: Record<string, unknown>, data: unknown): boolean {
  // Basic structural validation: checks required fields and types
  const sch = schema as Record<string, unknown>;
  const props = sch.properties as Record<string, unknown> | undefined;
  const required = sch.required as string[] | undefined;

  if (typeof data !== "object" || data === null) {
    return false;
  }

  const obj = data as Record<string, unknown>;

  // Check required fields
  if (Array.isArray(required)) {
    for (const field of required) {
      if (!(field in obj)) {
        return false;
      }
    }
  }

  // Type-check known properties
  if (props !== undefined) {
    for (const [key, value] of Object.entries(obj)) {
      const propSchema = props[key] as Record<string, unknown> | undefined;
      if (propSchema !== undefined) {
        const type = propSchema.type as string | undefined;
        if (type === "string" && typeof value !== "string") return false;
        if (type === "number" && typeof value !== "number") return false;
        if (type === "integer" && !Number.isInteger(value)) return false;
        if (type === "boolean" && typeof value !== "boolean") return false;
        if (type === "array" && !Array.isArray(value)) return false;

        // Check enum values
        const enumValues = propSchema.enum as string[] | undefined;
        if (enumValues !== undefined && typeof value === "string" && !enumValues.includes(value)) {
          return false;
        }
      }
    }
  }

  return true;
}

describe("Validation Schemas", () => {
  // -----------------------------------------------------------------------
  // chatMessageSchema
  // -----------------------------------------------------------------------
  describe("chatMessageSchema", () => {
    it("has required role and content fields", () => {
      const props = chatMessageSchema.properties as Record<string, unknown>;
      assert.ok(props.role, "role property should exist");
      assert.ok(props.content, "content property should exist");
    });

    it("role enum includes standard roles", () => {
      const roleSchema = chatMessageSchema.properties.role as Record<string, unknown>;
      const enumValues = roleSchema.enum as string[];
      assert.ok(enumValues.includes("system"));
      assert.ok(enumValues.includes("user"));
      assert.ok(enumValues.includes("assistant"));
      assert.ok(enumValues.includes("tool"));
    });

    it("requires role and content", () => {
      const required = chatMessageSchema.required as unknown as string[];
      assert.ok(required.includes("role"));
      assert.ok(required.includes("content"));
    });
  });

  // -----------------------------------------------------------------------
  // chatCompletionRequestSchema
  // -----------------------------------------------------------------------
  describe("chatCompletionRequestSchema", () => {
    it("has model and messages as required fields", () => {
      const required = chatCompletionRequestSchema.required as unknown as string[];
      assert.ok(required.includes("model"));
      assert.ok(required.includes("messages"));
    });

    it("validates a valid chat completion request", () => {
      const valid = validate(chatCompletionRequestSchema, {
        model: "gpt-4",
        messages: [{ role: "user", content: "hello" }],
        temperature: 0.7
      });
      assert.equal(valid, true);
    });

    it("rejects request without model", () => {
      const valid = validate(chatCompletionRequestSchema, {
        messages: [{ role: "user", content: "hello" }]
      });
      assert.equal(valid, false);
    });

    it("rejects request without messages", () => {
      const valid = validate(chatCompletionRequestSchema, {
        model: "gpt-4"
      });
      assert.equal(valid, false);
    });

    it("allows optional fields", () => {
      const valid = validate(chatCompletionRequestSchema, {
        model: "gpt-4",
        messages: [{ role: "user", content: "hello" }],
        stream: true,
        temperature: 1.5,
        max_tokens: 100,
        top_p: 0.9,
        frequency_penalty: 0.5,
        presence_penalty: -0.5,
        stop: ["\n", "END"],
        user: "user-123"
      });
      assert.equal(valid, true);
    });

    it("has sensible defaults for optional fields", () => {
      assert.equal(chatCompletionRequestSchema.properties.stream?.default, false);
      assert.equal(chatCompletionRequestSchema.properties.temperature?.default, 1.0);
      assert.equal(chatCompletionRequestSchema.properties.top_p?.default, 1.0);
    });
  });

  // -----------------------------------------------------------------------
  // embeddingRequestSchema
  // -----------------------------------------------------------------------
  describe("embeddingRequestSchema", () => {
    it("has model and input as required fields", () => {
      const required = embeddingRequestSchema.required as unknown as string[];
      assert.ok(required.includes("model"));
      assert.ok(required.includes("input"));
    });

    it("validates a valid embedding request with string input", () => {
      const valid = validate(embeddingRequestSchema, {
        model: "text-embedding-3-small",
        input: "hello world"
      });
      assert.equal(valid, true);
    });

    it("validates a valid embedding request with array input", () => {
      const valid = validate(embeddingRequestSchema, {
        model: "text-embedding-3-small",
        input: ["hello", "world"]
      });
      assert.equal(valid, true);
    });

    it("rejects request without model", () => {
      const valid = validate(embeddingRequestSchema, {
        input: "hello"
      });
      assert.equal(valid, false);
    });

    it("has float as default encoding format", () => {
      assert.equal(embeddingRequestSchema.properties.encoding_format?.default, "float");
    });

    it("encoding format enum has float and base64", () => {
      const enumValues = embeddingRequestSchema.properties.encoding_format?.enum as unknown as string[];
      assert.ok(enumValues.includes("float"));
      assert.ok(enumValues.includes("base64"));
    });
  });

  // -----------------------------------------------------------------------
  // responsesRequestSchema
  // -----------------------------------------------------------------------
  describe("responsesRequestSchema", () => {
    it("has model and input as required fields", () => {
      const required = responsesRequestSchema.required as unknown as string[];
      assert.ok(required.includes("model"));
      assert.ok(required.includes("input"));
    });

    it("validates a valid responses request", () => {
      const valid = validate(responsesRequestSchema, {
        model: "gpt-4",
        input: "Hello, how are you?"
      });
      assert.equal(valid, true);
    });

    it("validates with all optional fields", () => {
      const valid = validate(responsesRequestSchema, {
        model: "gpt-4",
        input: "Explain AI",
        instructions: "Be concise",
        max_output_tokens: 500,
        temperature: 0.8,
        top_p: 0.95
      });
      assert.equal(valid, true);
    });

    it("has sensible defaults for temperature", () => {
      assert.equal(responsesRequestSchema.properties.temperature?.default, 1.0);
    });
  });
});
