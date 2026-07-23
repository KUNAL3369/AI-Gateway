import { describe, it, afterEach, mock } from "node:test";
import assert from "node:assert/strict";

import { runCli } from "./index.js";

describe("CLI", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  function captureOutput(): { logs: string[]; errors: string[] } {
    const logs: string[] = [];
    const errors: string[] = [];

    mock.method(console, "log", (msg: string) => { logs.push(msg); });
    mock.method(console, "error", (msg: string) => { errors.push(msg); });
    mock.method(process, "exit", () => {});

    return { logs, errors };
  }

  describe("runCli", () => {
    it("handles version command", async () => {
      const { logs } = captureOutput();

      await runCli(["node", "main.js", "version"]);

      assert.ok(logs.some(l => l.toLowerCase().includes("version")), "version output expected");
    });

    it("handles help command", async () => {
      const { logs } = captureOutput();

      await runCli(["node", "main.js", "help"]);

      assert.ok(logs.some(l => l.includes("Usage")), "help output expected");
    });

    it("handles default (no args) as help", async () => {
      const { logs } = captureOutput();

      await runCli(["node", "main.js"]);

      assert.ok(logs.some(l => l.includes("Usage")), "default should show help");
    });

    it("handles doctor command", async () => {
      const { logs } = captureOutput();

      await runCli(["node", "main.js", "doctor"]);

      assert.ok(logs.some(l => l.includes("AIGateway Doctor")), "doctor output expected");
    });

    it("handles validate-config with missing path", async () => {
      const { errors } = captureOutput();

      await runCli(["node", "main.js", "validate-config"]);

      assert.ok(errors.some(l => l.includes("Usage")), "should show usage when path missing");
    });

    it("handles unknown command as help", async () => {
      const { logs } = captureOutput();

      await runCli(["node", "main.js", "unknown-command"]);

      assert.ok(logs.some(l => l.includes("Usage")), "unknown command should show help");
    });
  });
});
