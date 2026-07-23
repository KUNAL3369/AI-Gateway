/**
 * Plugin SDK — Manifest Validation.
 *
 * Validates PluginManifest fields against the expected schema, including
 * required fields, version format, permissions, and entrypoint paths.
 *
 * @module plugin/manifests/validation
 */

import type { PluginManifest, PluginPermission, PluginType, PluginVersion } from "../types.js";
import { CURRENT_SDK_VERSION } from "../registry.js";

// ---------------------------------------------------------------------------
// Validation result
// ---------------------------------------------------------------------------

export interface ManifestValidationResult {
  readonly valid: boolean;
  readonly errors: readonly ManifestValidationError[];
  readonly warnings: readonly ManifestValidationWarning[];
}

export interface ManifestValidationError {
  readonly field: string;
  readonly message: string;
}

export interface ManifestValidationWarning {
  readonly field: string;
  readonly message: string;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const VALID_PLUGIN_TYPES: readonly string[] = [
  "provider",
  "auth",
  "billing",
  "storage",
  "routing",
  "policy",
  "notification",
];

const VALID_PERMISSIONS: readonly string[] = [
  "network",
  "filesystem:read",
  "filesystem:write",
  "eventbus:publish",
  "eventbus:subscribe",
  "runtime:state",
  "storage:read",
  "storage:write",
];

const REQUIRED_FIELDS: readonly string[] = [
  "id",
  "name",
  "type",
  "version",
  "description",
  "entrypoint",
  "sdkVersion",
];

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/**
 * Validate a PluginManifest object.
 *
 * Checks:
 * - Required fields are present and non-empty
 * - Version format is valid {major, minor, patch}
 * - SDK version is compatible
 * - Plugin type is one of the 7 built-in types
 * - Permissions are valid (if declared)
 * - Entry point is non-empty
 * - ID format (no spaces, lowercase + hyphens recommended)
 * - Dependencies array contains strings
 * - configSchema is an object (if declared)
 *
 * @param manifest - The manifest to validate
 * @returns Validation result with errors and warnings
 */
export function validateManifest(manifest: Record<string, unknown>): ManifestValidationResult {
  const errors: ManifestValidationError[] = [];
  const warnings: ManifestValidationWarning[] = [];

  // Required fields
  for (const field of REQUIRED_FIELDS) {
    const value = manifest[field];
    if (value === undefined || value === null || value === "") {
      errors.push({ field, message: `Required field "${field}" is missing or empty` });
    }
  }

  // ID format
  const id = manifest["id"];
  if (typeof id === "string" && id.length > 0) {
    if (id.includes(" ")) {
      warnings.push({ field: "id", message: "Plugin ID contains spaces — use hyphens instead" });
    }
    if (id !== id.toLowerCase()) {
      warnings.push({ field: "id", message: "Plugin ID contains uppercase characters — lowercase is recommended" });
    }
    if (id.length > 128) {
      errors.push({ field: "id", message: "Plugin ID must be 128 characters or fewer" });
    }
  }

  // Version format
  const version = manifest["version"];
  if (version !== undefined && version !== null) {
    validateVersion(version as Record<string, unknown>, "version", errors);
  }

  // SDK version format and compatibility
  const sdkVersion = manifest["sdkVersion"];
  if (sdkVersion !== undefined && sdkVersion !== null) {
    const sdkVer = sdkVersion as Record<string, unknown>;
    validateVersion(sdkVer, "sdkVersion", errors);

    // Check SDK compatibility
    const major = typeof sdkVer["major"] === "number" ? sdkVer["major"] : -1;
    const minor = typeof sdkVer["minor"] === "number" ? sdkVer["minor"] : -1;

    if (major !== CURRENT_SDK_VERSION.major) {
      errors.push({
        field: "sdkVersion",
        message: `SDK major version mismatch: plugin requires ${major}, SDK provides ${CURRENT_SDK_VERSION.major}`,
      });
    } else if (minor > CURRENT_SDK_VERSION.minor) {
      errors.push({
        field: "sdkVersion",
        message: `SDK minor version too high: plugin requires ${minor}, SDK provides ${CURRENT_SDK_VERSION.minor}`,
      });
    }
  }

  // Plugin type
  const type = manifest["type"];
  if (typeof type === "string" && !VALID_PLUGIN_TYPES.includes(type)) {
    errors.push({
      field: "type",
      message: `Invalid plugin type "${type}". Must be one of: ${VALID_PLUGIN_TYPES.join(", ")}`,
    });
  }

  // Permissions
  const permissions = manifest["permissions"];
  if (Array.isArray(permissions)) {
    for (const perm of permissions) {
      if (typeof perm === "string" && !VALID_PERMISSIONS.includes(perm)) {
        errors.push({
          field: "permissions",
          message: `Invalid permission "${perm}". Must be one of: ${VALID_PERMISSIONS.join(", ")}`,
        });
      }
    }
  }

  // Entrypoint
  const entrypoint = manifest["entrypoint"];
  if (typeof entrypoint === "string" && entrypoint.length === 0) {
    errors.push({ field: "entrypoint", message: "Entrypoint must not be empty" });
  }

  // Dependencies
  const dependencies = manifest["dependencies"];
  if (Array.isArray(dependencies)) {
    for (let i = 0; i < dependencies.length; i++) {
      if (typeof dependencies[i] !== "string") {
        errors.push({
          field: `dependencies[${i}]`,
          message: `Dependency at index ${i} must be a string (plugin ID)`,
        });
      }
    }
    // Self-dependency check
    if (typeof id === "string" && dependencies.includes(id)) {
      errors.push({
        field: "dependencies",
        message: `Plugin "${id}" declares itself as a dependency (circular)`,
      });
    }
  }

  // configSchema
  const configSchema = manifest["configSchema"];
  if (configSchema !== undefined && configSchema !== null) {
    if (typeof configSchema !== "object" || Array.isArray(configSchema)) {
      errors.push({
        field: "configSchema",
        message: "configSchema must be a JSON Schema object",
      });
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

// ---------------------------------------------------------------------------
// Version validation helper
// ---------------------------------------------------------------------------

function validateVersion(
  version: Record<string, unknown>,
  fieldName: string,
  errors: ManifestValidationError[]
): void {
  if (typeof version !== "object" || version === null) {
    errors.push({ field: fieldName, message: `${fieldName} must be an object with {major, minor, patch}` });
    return;
  }

  for (const part of ["major", "minor", "patch"]) {
    const value = version[part];
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
      errors.push({
        field: `${fieldName}.${part}`,
        message: `${fieldName}.${part} must be a non-negative integer, got: ${JSON.stringify(value)}`,
      });
    }
  }
}
