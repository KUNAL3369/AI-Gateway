/**
 * Plugin SDK — Notification Plugin Adapter.
 *
 * Wraps the existing NotificationChannel interface into the plugin lifecycle.
 *
 * @module plugin/plugins/notification
 */

import type { NotificationChannel } from "../../application/ports/notification-channel.js";

import { Plugin } from "../interface.js";
import type { PluginManifest, PluginContext } from "../types.js";

// ---------------------------------------------------------------------------
// Notification Plugin Adapter
// ---------------------------------------------------------------------------

/**
 * Adapter that wraps an existing NotificationChannel into the plugin system.
 *
 * @example
 * ```typescript
 * const plugin = new NotificationPluginAdapter(
 *   myWebSocketChannel,
 *   { id: "notification:ws", name: "WebSocket Notifications" }
 * );
 * ```
 */
export class NotificationPluginAdapter extends Plugin implements NotificationChannel {
  public readonly manifest: PluginManifest;
  public readonly kind: "sse" | "websocket";
  private readonly channel: NotificationChannel;

  public constructor(
    channel: NotificationChannel,
    manifestOverrides?: Partial<PluginManifest>
  ) {
    super();
    this.channel = channel;
    this.kind = channel.kind;

    this.manifest = {
      id: `notification:${channel.kind}`,
      name: `${channel.kind} Notification Channel`,
      type: "notification" as const,
      version: { major: 1, minor: 0, patch: 0 },
      description: `Notification plugin for ${channel.kind} channels`,
      entrypoint: `./plugins/notification-${channel.kind}.js`,
      sdkVersion: { major: 1, minor: 0, patch: 0 },
      ...manifestOverrides,
    };
  }

  // -------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------

  public override async init(context: PluginContext): Promise<void> {
    await super.init(context);
  }

  public override async start(): Promise<void> {
    await super.start();
  }

  public override async stop(): Promise<void> {
    await super.stop();
  }

  public override async destroy(): Promise<void> {
    await super.destroy();
  }

  // -------------------------------------------------------------------
  // NotificationChannel implementation
  // -------------------------------------------------------------------

  public async publish(topic: string, payload: unknown): Promise<void> {
    this.assertState("active");
    return this.channel.publish(topic, payload);
  }
}
