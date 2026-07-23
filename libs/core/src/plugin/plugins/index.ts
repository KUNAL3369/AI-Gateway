/**
 * Plugin SDK — Plugin Type Adapters Barrel.
 *
 * Exports all 7 plugin type adapters that wrap existing system interfaces
 * into the plugin lifecycle framework.
 *
 * @module plugin/plugins
 */

export { ProviderPluginAdapter } from "./provider.plugin.js";
export { AuthPluginAdapter } from "./auth.plugin.js";
export { BillingPluginAdapter } from "./billing.plugin.js";
export { StoragePluginAdapter } from "./storage.plugin.js";
export type { StoragePluginStores } from "./storage.plugin.js";
export { RoutingPluginAdapter } from "./routing.plugin.js";
export { PolicyPlugin } from "./policy.plugin.js";
export type { PolicyType, PolicyContext, PolicyResult, PolicyRule } from "./policy.plugin.js";
export { NotificationPluginAdapter } from "./notification.plugin.js";
