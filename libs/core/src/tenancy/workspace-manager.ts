import { randomUUID } from "node:crypto";

import type { Result } from "@aigateway/shared";

import type { GatewayEventMap } from "../domain/events/index.js";
import type { EventBus } from "../application/ports/event-bus.js";

import type { TenantManager } from "./tenant-manager.js";
import type {
  Workspace,
  WorkspaceStatus,
  TenantError
} from "./types.js";
import {
  tenantNotFound,
  tenantSuspended,
  workspaceNotFound,
  workspaceAlreadyExists,
  workspaceLimitReached
} from "./types.js";

// ---------------------------------------------------------------------------
// Read model
// ---------------------------------------------------------------------------

export interface WorkspaceReadModel {
  readonly id: string;
  readonly tenantId: string;
  readonly name: string;
  readonly status: WorkspaceStatus;
  readonly apiKeyRef: string;
  readonly createdAt: string;
}

function createWorkspaceReadModel(workspace: Workspace): WorkspaceReadModel {
  return Object.freeze({
    id: workspace.id,
    tenantId: workspace.tenantId,
    name: workspace.name,
    status: workspace.status,
    apiKeyRef: workspace.apiKeyRef,
    createdAt: workspace.createdAt
  });
}

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export interface WorkspaceManagerOptions {
  readonly eventBus: EventBus<GatewayEventMap>;
  readonly tenantManager: TenantManager;
}

// ---------------------------------------------------------------------------
// WorkspaceManager
// ---------------------------------------------------------------------------

export class WorkspaceManager {
  private readonly eventBus: EventBus<GatewayEventMap>;
  private readonly tenantManager: TenantManager;
  private readonly workspaces: Map<string, Workspace>;

  public constructor(options: WorkspaceManagerOptions) {
    this.eventBus = options.eventBus;
    this.tenantManager = options.tenantManager;
    this.workspaces = new Map();
  }

  // -----------------------------------------------------------------------
  // Queries
  // -----------------------------------------------------------------------

  public getWorkspace(workspaceId: string): WorkspaceReadModel | undefined {
    const workspace = this.workspaces.get(workspaceId);
    return workspace === undefined
      ? undefined
      : createWorkspaceReadModel(workspace);
  }

  public listWorkspaces(tenantId: string): readonly WorkspaceReadModel[] {
    const result: WorkspaceReadModel[] = [];

    for (const workspace of this.workspaces.values()) {
      if (workspace.tenantId === tenantId) {
        result.push(createWorkspaceReadModel(workspace));
      }
    }

    return Object.freeze(result);
  }

  public listAllWorkspaces(): readonly WorkspaceReadModel[] {
    const result: WorkspaceReadModel[] = [];

    for (const workspace of this.workspaces.values()) {
      result.push(createWorkspaceReadModel(workspace));
    }

    return Object.freeze(result);
  }

  // -----------------------------------------------------------------------
  // Mutations
  // -----------------------------------------------------------------------

  public async createWorkspace(
    tenantId: string,
    id: string,
    name: string,
    apiKeyRef: string
  ): Promise<Result<WorkspaceReadModel, TenantError>> {
    // Validate tenant exists and is active
    if (!this.tenantManager.isTenantActive(tenantId)) {
      const existing = this.tenantManager.getTenant(tenantId);
      if (existing === undefined) {
        return { ok: false, error: tenantNotFound(tenantId) };
      }
      return { ok: false, error: tenantSuspended(tenantId) };
    }

    // Check workspace uniqueness
    if (this.workspaces.has(id)) {
      return { ok: false, error: workspaceAlreadyExists(id) };
    }

    // Enforce max workspaces limit
    const config = this.tenantManager.getTenantConfig(tenantId);
    const maxWorkspaces = config?.maxWorkspaces ?? 10;
    const currentCount = this.countWorkspacesForTenant(tenantId);

    if (currentCount >= maxWorkspaces) {
      return { ok: false, error: workspaceLimitReached(tenantId) };
    }

    const workspace: Workspace = Object.freeze({
      id,
      tenantId,
      name,
      status: "active",
      apiKeyRef,
      createdAt: new Date().toISOString()
    });

    this.workspaces.set(id, workspace);

    await this.eventBus.publish(
      this.createEvent("WorkspaceCreated", { workspaceId: id, tenantId, name })
    );

    return { ok: true, value: createWorkspaceReadModel(workspace) };
  }

  public async updateWorkspace(
    workspaceId: string,
    updates: {
      readonly name?: string;
      readonly apiKeyRef?: string;
      readonly status?: WorkspaceStatus;
    }
  ): Promise<Result<WorkspaceReadModel, TenantError>> {
    const existing = this.workspaces.get(workspaceId);

    if (existing === undefined) {
      return { ok: false, error: workspaceNotFound(workspaceId) };
    }

    const updated: Workspace = Object.freeze({
      ...existing,
      ...(updates.name !== undefined ? { name: updates.name } : {}),
      ...(updates.apiKeyRef !== undefined
        ? { apiKeyRef: updates.apiKeyRef }
        : {}),
      ...(updates.status !== undefined ? { status: updates.status } : {})
    });

    this.workspaces.set(workspaceId, updated);

    await this.eventBus.publish(
      this.createEvent("WorkspaceUpdated", {
        workspaceId,
        tenantId: existing.tenantId
      })
    );

    return { ok: true, value: createWorkspaceReadModel(updated) };
  }

  public async deleteWorkspace(
    workspaceId: string
  ): Promise<Result<WorkspaceReadModel, TenantError>> {
    const existing = this.workspaces.get(workspaceId);

    if (existing === undefined) {
      return { ok: false, error: workspaceNotFound(workspaceId) };
    }

    // Soft-delete: mark status as deleted
    const deleted: Workspace = Object.freeze({
      ...existing,
      status: "deleted" as const
    });

    this.workspaces.set(workspaceId, deleted);

    await this.eventBus.publish(
      this.createEvent("WorkspaceDeleted", {
        workspaceId,
        tenantId: existing.tenantId
      })
    );

    return { ok: true, value: createWorkspaceReadModel(deleted) };
  }

  /**
   * Delete all workspaces belonging to a tenant. Used for cascade deletion
   * when a tenant is deleted.
   */
  public async deleteWorkspacesForTenant(
    tenantId: string
  ): Promise<readonly WorkspaceReadModel[]> {
    const results: WorkspaceReadModel[] = [];

    for (const workspace of this.workspaces.values()) {
      if (workspace.tenantId === tenantId && workspace.status !== "deleted") {
        const deleted: Workspace = Object.freeze({
          ...workspace,
          status: "deleted" as const
        });

        this.workspaces.set(workspace.id, deleted);
        results.push(createWorkspaceReadModel(deleted));

        await this.eventBus.publish(
          this.createEvent("WorkspaceDeleted", {
            workspaceId: workspace.id,
            tenantId
          })
        );
      }
    }

    return Object.freeze(results);
  }

  // -----------------------------------------------------------------------
  // Private helpers
  // -----------------------------------------------------------------------

  private countWorkspacesForTenant(tenantId: string): number {
    let count = 0;

    for (const workspace of this.workspaces.values()) {
      if (workspace.tenantId === tenantId && workspace.status !== "deleted") {
        count++;
      }
    }

    return count;
  }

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
