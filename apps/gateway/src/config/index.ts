import { watch, type FSWatcher } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";

import type { GatewayConfig } from "@aigateway/core";

const accountStatusSchema = z.enum([
  "ACTIVE",
  "DEGRADED",
  "RATE_LIMITED",
  "QUOTA_EXHAUSTED",
  "CIRCUIT_OPEN",
  "COOLDOWN",
  "DISABLED",
  "INVALID_CREDENTIALS",
  "UNKNOWN"
]);

const providerAccountSchema = z.object({
  id: z.string().min(1),
  providerId: z.string().min(1),
  label: z.string().min(1),
  apiKeyRef: z.string().min(1),
  priority: z.number().int(),
  weight: z.number().positive(),
  enabled: z.boolean(),
  status: accountStatusSchema
});

const providerConfigSchema = z.object({
  type: z.string().min(1),
  baseUrl: z.string().url().optional(),
  enabled: z.boolean()
});

const modelRoutePreferenceSchema = z.object({
  providerId: z.string().min(1),
  model: z.string().min(1),
  accountId: z.string().min(1).optional()
});

const modelAliasSchema = z.object({
  name: z.string().min(1),
  routes: z.array(modelRoutePreferenceSchema).min(1)
});

const projectAffinityRuleSchema = z.object({
  workspacePattern: z.string().min(1),
  accountId: z.string().min(1).optional(),
  providerId: z.string().min(1).optional(),
  modelAlias: z.string().min(1).optional()
});

export const gatewayConfigSchema = z
  .object({
    server: z.object({
      host: z.string().min(1),
      port: z.number().int().min(1).max(65_535)
    }),
    providers: z.record(providerConfigSchema),
    accounts: z.array(providerAccountSchema),
    aliases: z.record(modelAliasSchema),
    affinity: z.record(projectAffinityRuleSchema)
  })
  .strict();

export type ConfigChangeReason = "initial-load" | "manual-reload" | "file-change";

export type ConfigLoadResult =
  | {
      readonly ok: true;
      readonly config: GatewayConfig;
      readonly reason: ConfigChangeReason;
    }
  | {
      readonly ok: false;
      readonly error: Error;
      readonly previousConfig?: GatewayConfig;
      readonly reason: ConfigChangeReason;
    };

export interface ConfigChangedEvent {
  readonly config: GatewayConfig;
  readonly reason: ConfigChangeReason;
}

export type ConfigChangedHandler = (event: ConfigChangedEvent) => void;

export interface ConfigService {
  load(): Promise<GatewayConfig>;
  reload(reason?: ConfigChangeReason): Promise<ConfigLoadResult>;
  getConfig(): GatewayConfig | undefined;
  getLastError(): Error | undefined;
  onChange(handler: ConfigChangedHandler): () => void;
  watch(): void;
  close(): Promise<void>;
}

export interface ConfigServiceOptions {
  readonly configPath: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly watchDebounceMs?: number;
}

export class ConfigValidationError extends Error {
  public readonly issues: readonly ConfigValidationIssue[];

  public constructor(issues: readonly ConfigValidationIssue[]) {
    super(`Invalid gateway configuration: ${formatIssues(issues)}`);
    this.name = "ConfigValidationError";
    this.issues = issues;
  }
}

export interface ConfigValidationIssue {
  readonly path: string;
  readonly message: string;
}

export async function loadGatewayConfig(
  configPath: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<GatewayConfig> {
  const raw = await readFile(resolve(configPath), "utf8");
  const parsed = JSON.parse(raw) as unknown;
  const substituted = substituteEnvironmentVariables(parsed, env);
  const result = gatewayConfigSchema.safeParse(substituted);

  if (!result.success) {
    throw new ConfigValidationError(
      result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message
      }))
    );
  }

  return pruneUndefined(result.data) as GatewayConfig;
}

export function createConfigService(options: ConfigServiceOptions): ConfigService {
  return new FileConfigService(options);
}

class FileConfigService implements ConfigService {
  private readonly configPath: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly watchDebounceMs: number;
  private readonly handlers = new Set<ConfigChangedHandler>();

  private currentConfig: GatewayConfig | undefined;
  private lastError: Error | undefined;
  private watcher: FSWatcher | undefined;
  private reloadTimer: NodeJS.Timeout | undefined;

  public constructor(options: ConfigServiceOptions) {
    this.configPath = resolve(options.configPath);
    this.env = options.env ?? process.env;
    this.watchDebounceMs = options.watchDebounceMs ?? 100;
  }

  public async load(): Promise<GatewayConfig> {
    const config = await loadGatewayConfig(this.configPath, this.env);
    this.currentConfig = config;
    this.lastError = undefined;
    this.emit({ config, reason: "initial-load" });
    return config;
  }

  public async reload(
    reason: ConfigChangeReason = "manual-reload"
  ): Promise<ConfigLoadResult> {
    try {
      const config = await loadGatewayConfig(this.configPath, this.env);
      this.currentConfig = config;
      this.lastError = undefined;
      this.emit({ config, reason });
      return { ok: true, config, reason };
    } catch (error) {
      const normalizedError = toError(error);
      this.lastError = normalizedError;

      const failure: ConfigLoadResult = {
        ok: false,
        error: normalizedError,
        reason,
        ...(this.currentConfig === undefined
          ? {}
          : { previousConfig: this.currentConfig })
      };

      return failure;
    }
  }

  public getConfig(): GatewayConfig | undefined {
    return this.currentConfig;
  }

  public getLastError(): Error | undefined {
    return this.lastError;
  }

  public onChange(handler: ConfigChangedHandler): () => void {
    this.handlers.add(handler);

    return () => {
      this.handlers.delete(handler);
    };
  }

  public watch(): void {
    if (this.watcher !== undefined) {
      return;
    }

    this.watcher = watch(this.configPath, (eventType) => {
      if (eventType !== "change" && eventType !== "rename") {
        return;
      }

      this.scheduleFileReload();
    });
  }

  public async close(): Promise<void> {
    if (this.reloadTimer !== undefined) {
      clearTimeout(this.reloadTimer);
      this.reloadTimer = undefined;
    }

    if (this.watcher !== undefined) {
      this.watcher.close();
      this.watcher = undefined;
    }

    this.handlers.clear();
  }

  private scheduleFileReload(): void {
    if (this.reloadTimer !== undefined) {
      clearTimeout(this.reloadTimer);
    }

    this.reloadTimer = setTimeout(() => {
      this.reloadTimer = undefined;
      void this.reload("file-change");
    }, this.watchDebounceMs);
  }

  private emit(event: ConfigChangedEvent): void {
    for (const handler of this.handlers) {
      handler(event);
    }
  }
}

function substituteEnvironmentVariables(
  value: unknown,
  env: NodeJS.ProcessEnv
): unknown {
  if (typeof value === "string") {
    return substituteString(value, env);
  }

  if (Array.isArray(value)) {
    return value.map((item) => substituteEnvironmentVariables(item, env));
  }

  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [
        key,
        substituteEnvironmentVariables(entry, env)
      ])
    );
  }

  return value;
}

function substituteString(value: string, env: NodeJS.ProcessEnv): string {
  return value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_match, name: string) => {
    const replacement = env[name];

    if (replacement === undefined) {
      throw new Error(`Environment variable ${name} is not defined`);
    }

    return replacement;
  });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pruneUndefined(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => pruneUndefined(item));
  }

  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, entry]) => entry !== undefined)
        .map(([key, entry]) => [key, pruneUndefined(entry)])
    );
  }

  return value;
}

function formatIssues(issues: readonly ConfigValidationIssue[]): string {
  return issues
    .map((issue) => `${issue.path || "<root>"}: ${issue.message}`)
    .join("; ");
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}
