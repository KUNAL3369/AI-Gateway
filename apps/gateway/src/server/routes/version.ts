/**
 * Version information for the gateway.
 *
 * Reads from environment variables (CI/CD) or falls back to package.json.
 */

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export interface VersionData {
  readonly version: string;
  readonly commit: string;
  readonly buildTime: string;
}

let _versionData: VersionData | undefined;

export function getVersionData(): VersionData {
  if (_versionData !== undefined) {
    return _versionData;
  }

  // Start with environment variables (set during CI/CD build)
  let version = process.env.AIGATEWAY_VERSION ?? "";
  let commit = process.env.AIGATEWAY_COMMIT_SHA ?? "";
  let buildTime = process.env.AIGATEWAY_BUILD_TIME ?? "";

  // Fall back to reading package.json from the dist-relative path
  if (version === "") {
    try {
      const __dirname = dirname(fileURLToPath(import.meta.url));
      // At runtime: dist/server/routes/ -> dist/ -> apps/gateway/ -> package.json
      const pkgPath = join(__dirname, "..", "..", "..", "package.json");
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { version?: string };
      version = pkg.version ?? "0.0.0";
    } catch {
      version = "0.0.0";
    }
  }

  _versionData = { version, commit, buildTime };
  return _versionData;
}
