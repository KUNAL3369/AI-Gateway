/**
 * Gateway storage layer — factory, config, and backend re-exports.
 */

export { createStorage, type StorageContainer } from "./factory.js";
export { loadStorageConfig } from "./config.js";

// Re-export backend-specific modules
export * from "./sqlite/index.js";
export * from "./redis/index.js";
export * from "./postgres/index.js";
