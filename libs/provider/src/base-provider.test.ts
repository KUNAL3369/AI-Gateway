import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { extractErrorMessage } from "./base-provider.js";

describe("extractErrorMessage", () => {
  it("returns undefined for null body", () => {
    assert.equal(extractErrorMessage(null), undefined);
  });

  it("returns undefined for undefined body", () => {
    assert.equal(extractErrorMessage(undefined), undefined);
  });

  it("returns string body as-is", () => {
    assert.equal(extractErrorMessage("error occurred"), "error occurred");
  });

  it("extracts OpenAI-style error message", () => {
    const body = { error: { message: "Incorrect API key" } };
    assert.equal(extractErrorMessage(body), "Incorrect API key");
  });

  it("extracts Anthropic-style error message", () => {
    const body = { error: { message: "Invalid request" } };
    assert.equal(extractErrorMessage(body), "Invalid request");
  });

  it("extracts Google-style error message", () => {
    const body = { error: { message: "API key not valid" } };
    assert.equal(extractErrorMessage(body), "API key not valid");
  });

  it("extracts generic message field", () => {
    const body = { message: "Something went wrong" };
    assert.equal(extractErrorMessage(body), "Something went wrong");
  });

  it("returns undefined when no recognizable error shape", () => {
    const body = { foo: "bar", baz: 42 };
    assert.equal(extractErrorMessage(body), undefined);
  });

  it("returns undefined for empty object", () => {
    assert.equal(extractErrorMessage({}), undefined);
  });
});
