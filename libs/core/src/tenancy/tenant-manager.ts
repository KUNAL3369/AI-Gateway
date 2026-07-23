import { randomUUID } from "node:crypto";

import type { Result } from "@aigateway/shared";

import type { GatewayEventMap } from "../domain/events/index.js";
import type { EventBus } from "../application/ports/event-bus.js";

import type {
  Tenant,
  TenantConfig,
  TenantError
} from "./types.js";
import {
  tenantNotFound,
  tenantAlreadyExists,
  DEFAULT_TENANT_CONFIG
} from "./types.js";

// ---------------------------------------------------------------------------
// Read model
// ---------------------------------------------------------------------------

export interface TenantReadModel {
  readonly id: string;
  readonly name: string;
  readonly status: Tenant["status"];
  readonly createdAt: string;
  readonly config: TenantConfig;
}

function createTenantReadModel(tenant: Tenant): TenantReadModel {
  return Object.freeze({
    id: tenant.id,
    name: tenant.name,
    status: tenant.status,
    createdAt: tenant.createdAt,
    config: tenant.config
  });
}

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export interface TenantManagerOptions {
  readonly eventBus: EventBus<GatewayEventMap>;
}

// ---------------------------------------------------------------------------
// TenantManager
// ---------------------------------------------------------------------------

export class TenantManager {
  private readonly eventBus: EventBus<GatewayEventMap>;
  private readonly tenants: Map<string, Tenant>;

  public constructor(options: TenantManagerOptions) {
    this.eventBus = options.eventBus;
    this.tenants = new Map();
  }

  // -----------------------------------------------------------------------
  // Queries
  // -----------------------------------------------------------------------

  public getTenant(tenantId: string): TenantReadModel | undefined {
    const tenant = this.tenants.get(tenantId);
    return tenant === undefined ? undefined : createTenantReadModel(tenant);
  }

  public listTenants(): readonly TenantReadModel[] {
    const result: TenantReadModel[] = [];

    for (const tenant of this.tenants.values()) {
      result.push(createTenantReadModel(tenant));
    }

    return Object.freeze(result);
  }

  // -----------------------------------------------------------------------
  // Mutations
  // -----------------------------------------------------------------------

  public async createTenant(
    id: string,
    name: string,
    configOverrides?: Partial<TenantConfig>
  ): Promise<Result<TenantReadModel, TenantError>> {
    if (this.tenants.has(id)) {
      return { ok: false, error: tenantAlreadyExists(id) };
    }

    const tenant: Tenant = Object.freeze({
      id,
      name,
      status: "active",
      createdAt: new Date().toISOString(),
      config: Object.freeze({
        ...DEFAULT_TENANT_CONFIG,
        ...configOverrides,
        rateLimits: Object.freeze({
          ...DEFAULT_TENANT_CONFIG.rateLimits,
          ...(configOverrides?.rateLimits ?? {})
        }),
        quotas: Object.freeze({
          ...DEFAULT_TENANT_CONFIG.quotas,
          ...(configOverrides?.quotas ?? {})
        }),
        allowedProviders: configOverrides?.allowedProviders
          ?? DEFAULT_TENANT_CONFIG.allowedProviders
      })
    });

    this.tenants.set(id, tenant);

    await this.eventBus.publish(
      this.createEvent("TenantCreated", { tenantId: id, name })
    );

    return { ok: true, value: createTenantReadModel(tenant) };
  }

  public async updateTenant(
    tenantId: string,
    updates: { readonly name?: string; readonly config?: Partial<TenantConfig> }
  ): Promise<Result<TenantReadModel, TenantError>> {
    const existing = this.tenants.get(tenantId);

    if (existing === undefined) {
      return { ok: false, error: tenantNotFound(tenantId) };
    }

    const updated: Tenant = Object.freeze({
      ...existing,
      ...(updates.name !== undefined ? { name: updates.name } : {}),
      ...(updates.config !== undefined
        ? {
            config: Object.freeze({
              ...existing.config,
              ...updates.config,
              ...(updates.config.rateLimits !== undefined
                ? {
                    rateLimits: Object.freeze({
                      ...existing.config.rateLimits,
                      ...updates.config.rateLimits
                    })
                  }
                : {}),
              ...(updates.config.quotas !== undefined
                ? {
                    quotas: Object.freeze({
                      ...existing.config.quotas,
                      ...updates.config.quotas
                    })
                  }
                : {})
            })
          }
        : {})
    });

    this.tenants.set(tenantId, updated);

    await this.eventBus.publish(
      this.createEvent("TenantUpdated", { tenantId })
    );

    return { ok: true, value: createTenantReadModel(updated) };
  }

  public async deleteTenant(
    tenantId: string
  ): Promise<Result<TenantReadModel, TenantError>> {
    const existing = this.tenants.get(tenantId);

    if (existing === undefined) {
      return { ok: false, error: tenantNotFound(tenantId) };
    }

    // Soft-delete: mark status as deleted
    const deleted: Tenant = Object.freeze({
      ...existing,
      status: "deleted" as const
    });

    this.tenants.set(tenantId, deleted);

    await this.eventBus.publish(
      this.createEvent("TenantDeleted", { tenantId })
    );

    return { ok: true, value: createTenantReadModel(deleted) };
  }

  // -----------------------------------------------------------------------
  // Internal — check if tenant exists and is not deleted (used by WorkspaceManager)
  // -----------------------------------------------------------------------

  public isTenantActive(tenantId: string): boolean {
    const tenant = this.tenants.get(tenantId);
    return tenant !== undefined && tenant.status === "active";
  }

  public getTenantConfig(tenantId: string): TenantConfig | undefined {
    const tenant = this.tenants.get(tenantId);
    return tenant?.config;
  }

  // -----------------------------------------------------------------------
  // Private helpers
  // -----------------------------------------------------------------------

  private createEvent<TName extends keyof GatewayEventMap & string>(
    name: TName,
    payload: GatewayEventMap[TName]["payload"]
  ): GatewayEventMap[TName] {
    return {
      id: randomUUID(),
      name,
      occurredAt: new Date(),
      payload
    } as GatewayEventMap[TName];
  }
}
