import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  ConfigValidationError,
  createConfigService,
  loadGatewayConfig
} from "../dist/config/index.js";

async function withTempConfig(testBody) {
  const directory = await mkdtemp(join(tmpdir(), "aigateway-config-"));
  const configPath = join(directory, "gateway.json");

  try {
    await testBody(configPath);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function validConfig(overrides = {}) {
  return {
    server: {
      host: "127.0.0.1",
      port: 8787
    },
    providers: {
      openai: {
        type: "openai",
        enabled: true
      }
    },
    accounts: [
      {
        id: "account-1",
        providerId: "openai",
        label: "Primary",
        apiKeyRef: "env:OPENAI_API_KEY",
        priority: 1,
        weight: 1,
        enabled: true,
        status: "ACTIVE"
      }
    ],
    aliases: {
      coding: {
        name: "coding",
        routes: [
          {
            providerId: "openai",
            model: "gpt-5",
            accountId: "account-1"
          }
        ]
      }
    },
    affinity: {
      crm: {
        workspacePattern: "D:/work/crm",
        accountId: "account-1"
      }
    },
    ...overrides
  };
}

async function writeJson(filePath, value) {
  await writeFile(filePath, JSON.stringify(value, null, 2), "utf8");
}

test("loadGatewayConfig loads and validates gateway.json", async () => {
  await withTempConfig(async (configPath) => {
    await writeJson(configPath, validConfig());

    const config = await loadGatewayConfig(configPath);

    assert.equal(config.server.host, "127.0.0.1");
    assert.equal(config.server.port, 8787);
    assert.equal(config.providers.openai.type, "openai");
    assert.equal(config.accounts[0].id, "account-1");
    assert.equal(config.aliases.coding.routes[0].model, "gpt-5");
    assert.equal(config.affinity.crm.workspacePattern, "D:/work/crm");
  });
});

test("loadGatewayConfig substitutes environment variables in strings", async () => {
  await withTempConfig(async (configPath) => {
    const previous = process.env.AIGATEWAY_TEST_KEY;
    process.env.AIGATEWAY_TEST_KEY = "env:resolved-key";

    try {
      await writeJson(
        configPath,
        validConfig({
          accounts: [
            {
              id: "account-1",
              providerId: "openai",
              label: "Primary",
              apiKeyRef: "${AIGATEWAY_TEST_KEY}",
              priority: 1,
              weight: 1,
              enabled: true,
              status: "ACTIVE"
            }
          ]
        })
      );

      const config = await loadGatewayConfig(configPath);

      assert.equal(config.accounts[0].apiKeyRef, "env:resolved-key");
    } finally {
      if (previous === undefined) {
        delete process.env.AIGATEWAY_TEST_KEY;
      } else {
        process.env.AIGATEWAY_TEST_KEY = previous;
      }
    }
  });
});

test("loadGatewayConfig rejects missing environment variables", async () => {
  await withTempConfig(async (configPath) => {
    delete process.env.AIGATEWAY_MISSING_KEY;
    await writeJson(
      configPath,
      validConfig({
        accounts: [
          {
            id: "account-1",
            providerId: "openai",
            label: "Primary",
            apiKeyRef: "${AIGATEWAY_MISSING_KEY}",
            priority: 1,
            weight: 1,
            enabled: true,
            status: "ACTIVE"
          }
        ]
      })
    );

    await assert.rejects(
      () => loadGatewayConfig(configPath),
      /Environment variable AIGATEWAY_MISSING_KEY is not defined/
    );
  });
});

test("loadGatewayConfig reports validation errors", async () => {
  await withTempConfig(async (configPath) => {
    await writeJson(configPath, validConfig({ server: { host: "", port: 0 } }));

    await assert.rejects(
      () => loadGatewayConfig(configPath),
      (error) =>
        error instanceof ConfigValidationError &&
        error.issues.some((issue) => issue.path === "server.host") &&
        error.issues.some((issue) => issue.path === "server.port")
    );
  });
});

test("ConfigService preserves previous valid config after failed reload", async () => {
  await withTempConfig(async (configPath) => {
    await writeJson(configPath, validConfig());
    const service = createConfigService({ configPath });

    const firstConfig = await service.load();
    assert.equal(firstConfig.server.port, 8787);

    await writeJson(configPath, validConfig({ server: { host: "", port: 1 } }));
    const result = await service.reload("manual-reload");

    assert.equal(result.ok, false);
    assert.equal(service.getConfig()?.server.port, 8787);
    assert.equal(service.getLastError() instanceof ConfigValidationError, true);
    await service.close();
  });
});

test("ConfigService updates current config after successful reload", async () => {
  await withTempConfig(async (configPath) => {
    await writeJson(configPath, validConfig());
    const service = createConfigService({ configPath });

    await service.load();
    await writeJson(
      configPath,
      validConfig({ server: { host: "127.0.0.1", port: 8788 } })
    );

    const result = await service.reload("manual-reload");

    assert.equal(result.ok, true);
    assert.equal(service.getConfig()?.server.port, 8788);
    assert.equal(service.getLastError(), undefined);
    await service.close();
  });
});

test("ConfigService watches gateway.json and reloads on change", async () => {
  await withTempConfig(async (configPath) => {
    await writeJson(configPath, validConfig());
    const service = createConfigService({
      configPath,
      watchDebounceMs: 25
    });

    await service.load();

    const changed = new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error("Timed out waiting for config change")),
        2_000
      );

      service.onChange((event) => {
        if (event.config.server.port === 8790) {
          clearTimeout(timeout);
          resolve(event);
        }
      });
    });

    service.watch();
    await writeJson(
      configPath,
      validConfig({ server: { host: "127.0.0.1", port: 8790 } })
    );

    const event = await changed;

    assert.equal(event.reason, "file-change");
    assert.equal(service.getConfig()?.server.port, 8790);
    await service.close();
  });
});
