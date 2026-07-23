import type { TenantResolution } from "./types.js";

// ---------------------------------------------------------------------------
// TenantResolver
// ---------------------------------------------------------------------------

/**
 * Resolves a tenant from various request context sources.
 *
 * Strategies (in order of resolution in `resolve()`):
 * 1. Header — reads a custom header (default: X-Tenant-ID)
 * 2. JWT — reads the tenant_id claim from decoded JWT claims
 * 3. Subdomain — extracts the tenant from the first subdomain segment
 */
export class TenantResolver {
  // -----------------------------------------------------------------------
  // Individual strategies
  // -----------------------------------------------------------------------

  /**
   * Resolve tenant from an HTTP header.
   */
  public resolveFromHeader(
    headers: ReadonlyMap<string, string | string[] | undefined>,
    headerName: string = "X-Tenant-ID"
  ): TenantResolution | undefined {
    const value = headers.get(headerName);
    const tenantId = extractScalar(value);

    if (tenantId === undefined || tenantId.length === 0) {
      return undefined;
    }

    return Object.freeze({ source: "header", tenantId });
  }

  /**
   * Resolve tenant from decoded JWT claims.
   * Looks for `tenant_id` or `tid` claim.
   */
  public resolveFromJwt(
    jwtClaims: Readonly<Record<string, unknown>>
  ): TenantResolution | undefined {
    const tenantId =
      extractString(jwtClaims["tenant_id"]) ??
      extractString(jwtClaims["tid"]);

    if (tenantId === undefined || tenantId.length === 0) {
      return undefined;
    }

    return Object.freeze({ source: "jwt", tenantId });
  }

  /**
   * Resolve tenant from a hostname by extracting the first subdomain segment.
   *
   * Examples:
   *   "acme.gateway.example.com" → "acme"
   *   "gateway.example.com"      → undefined (no tenant subdomain)
   *   "localhost"                 → undefined
   */
  public resolveFromSubdomain(hostname: string): TenantResolution | undefined {
    const segments = hostname.split(".");

    // Need at least 3 segments for a tenant subdomain (tenant.gateway.example.com)
    if (segments.length < 3) {
      return undefined;
    }

    const tenantId = segments[0];

    if (tenantId === undefined || tenantId.length === 0) {
      return undefined;
    }

    return Object.freeze({ source: "subdomain", tenantId });
  }

  // -----------------------------------------------------------------------
  // Combined resolution
  // -----------------------------------------------------------------------

  /**
   * Try all resolution strategies in order: header → JWT → subdomain.
   * Returns the first successful resolution, or undefined.
   */
  public resolve(
    headers: ReadonlyMap<string, string | string[] | undefined>,
    hostname: string,
    jwtClaims?: Readonly<Record<string, unknown>>
  ): TenantResolution | undefined {
    const fromHeader = this.resolveFromHeader(headers);
    if (fromHeader !== undefined) {
      return fromHeader;
    }

    if (jwtClaims !== undefined) {
      const fromJwt = this.resolveFromJwt(jwtClaims);
      if (fromJwt !== undefined) {
        return fromJwt;
      }
    }

    return this.resolveFromSubdomain(hostname);
  }
}

// ---------------------------------------------------------------------------
// Private helpers
// ---------------------------------------------------------------------------

function extractScalar(
  value: string | string[] | undefined
): string | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (Array.isArray(value)) {
    return value[0];
  }

  return value;
}

function extractString(value: unknown): string | undefined {
  if (typeof value === "string" && value.length > 0) {
    return value;
  }

  return undefined;
}
