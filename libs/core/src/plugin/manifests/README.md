# Plugin Manifests

Every plugin declares a manifest — metadata that identifies the plugin, declares its type, version, dependencies, and permissions.

## Format

Manifests are embedded as a static `manifest` property on the Plugin class:

```typescript
class MyPlugin extends Plugin {
  public readonly manifest: PluginManifest = {
    id: "my-plugin",                             // Unique, stable identifier
    name: "My Plugin",                           // Human-readable name
    type: "provider",                            // One of the 7 types
    version: { major: 1, minor: 0, patch: 0 },   // Semantic version
    description: "Does something useful",        // Short description
    entrypoint: "./dist/my-plugin.js",           // Module path for loader
    sdkVersion: { major: 1, minor: 0, patch: 0 }, // SDK compatibility
    author: "Example Corp",                      // Optional
    dependencies: ["dep-plugin"],                 // Optional dependency IDs
    permissions: ["network"],                     // Capability declarations
    configSchema: {                               // JSON Schema for validation
      type: "object",
      properties: { apiKey: { type: "string" } }
    },
  };
}
```

## Loading from JSON

The `PluginLoader` also supports loading manifests from JSON files:

```json
{
  "id": "policy:rate-limits",
  "name": "Rate Limit Policy",
  "type": "policy",
  "version": { "major": 1, "minor": 0, "patch": 0 },
  "description": "Per-tenant rate limiting",
  "entrypoint": "./dist/rate-limit-policy.js",
  "sdkVersion": { "major": 1, "minor": 0, "patch": 0 },
  "configSchema": {
    "type": "object",
    "properties": {
      "maxRequests": { "type": "number", "default": 100 }
    }
  }
}
```

## Manifest Fields

| Field | Required | Description |
|-------|----------|-------------|
| `id` | Yes | Globally unique identifier (e.g., `provider:openai`) |
| `name` | Yes | Human-readable display name |
| `type` | Yes | One of `provider`, `auth`, `billing`, `storage`, `routing`, `policy`, `notification` |
| `version` | Yes | Semantic version `{major, minor, patch}` |
| `description` | Yes | Short description of the plugin's purpose |
| `entrypoint` | Yes | Module path (relative to manifest) for dynamic loading |
| `sdkVersion` | Yes | The SDK version this plugin targets |
| `author` | No | Plugin author or organisation |
| `dependencies` | No | Array of plugin IDs this plugin depends on |
| `permissions` | No | Array of required capabilities (see below) |
| `configSchema` | No | JSON Schema for validating user-provided config |

## Permissions

Plugins declare what capabilities they need:

| Permission | Description |
|------------|-------------|
| `network` | Make outbound HTTP/HTTPS requests |
| `filesystem:read` | Read files from runtime directory |
| `filesystem:write` | Write files to runtime directory |
| `eventbus:publish` | Publish domain events |
| `eventbus:subscribe` | Subscribe to domain events |
| `runtime:state` | Access runtime state |
| `storage:read` | Read from persistence stores |
| `storage:write` | Write to persistence stores |

## Version Compatibility

The SDK uses semantic versioning. Rules:

- **Major** must match exactly (breaking changes)
- **Plugin minor** must be ≤ SDK minor (plugin can use a subset)
- **Patch differences are ignored** (bug fixes are backward-compatible)

Example:
- Plugin target: `1.3.0`, SDK: `1.5.0` → ✅ Compatible
- Plugin target: `1.5.0`, SDK: `1.3.0` → ❌ Incompatible (minor > SDK)
- Plugin target: `2.0.0`, SDK: `1.0.0` → ❌ Incompatible (major mismatch)
