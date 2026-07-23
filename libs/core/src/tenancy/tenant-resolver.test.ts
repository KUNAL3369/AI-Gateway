import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { TenantResolver } from "./tenant-resolver.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function createResolver(): TenantResolver {
  return new TenantResolver();
}

function headersFrom(
  entries: Record<string, string>
): ReadonlyMap<string, string | string[] | undefined> {
  return new Map(Object.entries(entries));
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

void describe("TenantResolver", () => {
  // -----------------------------------------------------------------------
  // resolveFromHeader
  // -----------------------------------------------------------------------

  void describe("resolveFromHeader", () => {
    void it("resolves tenant from the default X-Tenant-ID header", () => {
      const resolver = createResolver();
      const headers = headersFrom({ "X-Tenant-ID": "acme" });

      const result = resolver.resolveFromHeader(headers);
      assert.notEqual(result, undefined);
      assert.equal(result!.source, "header");
      assert.equal(result!.tenantId, "acme");
    });

    void it("resolves tenant from a custom header name", () => {
      const resolver = createResolver();
      const headers = headersFrom({ "X-Custom-Tenant": "beta" });

      const result = resolver.resolveFromHeader(headers, "X-Custom-Tenant");
      assert.notEqual(result, undefined);
      assert.equal(result!.source, "header");
      assert.equal(result!.tenantId, "beta");
    });

    void it("returns undefined when header is missing", () => {
      const resolver = createResolver();
      const headers = headersFrom({});

      const result = resolver.resolveFromHeader(headers);
      assert.equal(result, undefined);
    });

    void it("returns undefined when header value is empty", () => {
      const resolver = createResolver();
      const headers = headersFrom({ "X-Tenant-ID": "" });

      const result = resolver.resolveFromHeader(headers);
      assert.equal(result, undefined);
    });

    void it("handles array header values by taking the first element", () => {
      const resolver = createResolver();
      const headers = new Map<string, string | string[] | undefined>([
        ["X-Tenant-ID", ["gamma", "delta"]]
      ]);

      const result = resolver.resolveFromHeader(headers);
      assert.notEqual(result, undefined);
      assert.equal(result!.tenantId, "gamma");
    });

    void it("returns a frozen resolution", () => {
      const resolver = createResolver();
      const headers = headersFrom({ "X-Tenant-ID": "acme" });

      const result = resolver.resolveFromHeader(headers);
      assert.notEqual(result, undefined);
      assert.ok(Object.isFrozen(result!));
    });
  });

  // -----------------------------------------------------------------------
  // resolveFromJwt
  // -----------------------------------------------------------------------

  void describe("resolveFromJwt", () => {
    void it("resolves tenant from tenant_id claim", () => {
      const resolver = createResolver();
      const claims = { tenant_id: "acme", sub: "user-1" };

      const result = resolver.resolveFromJwt(claims);
      assert.notEqual(result, undefined);
      assert.equal(result!.source, "jwt");
      assert.equal(result!.tenantId, "acme");
    });

    void it("resolves tenant from tid claim as fallback", () => {
      const resolver = createResolver();
      const claims = { tid: "beta" };

      const result = resolver.resolveFromJwt(claims);
      assert.notEqual(result, undefined);
      assert.equal(result!.source, "jwt");
      assert.equal(result!.tenantId, "beta");
    });

    void it("prefers tenant_id over tid", () => {
      const resolver = createResolver();
      const claims = { tenant_id: "alpha", tid: "beta" };

      const result = resolver.resolveFromJwt(claims);
      assert.notEqual(result, undefined);
      assert.equal(result!.tenantId, "alpha");
    });

    void it("returns undefined when no tenant claims exist", () => {
      const resolver = createResolver();
      const claims = { sub: "user-1" };

      const result = resolver.resolveFromJwt(claims);
      assert.equal(result, undefined);
    });

    void it("returns undefined for empty string claims", () => {
      const resolver = createResolver();
      const claims = { tenant_id: "" };

      const result = resolver.resolveFromJwt(claims);
      assert.equal(result, undefined);
    });
  });

  // -----------------------------------------------------------------------
  // resolveFromSubdomain
  // -----------------------------------------------------------------------

  void describe("resolveFromSubdomain", () => {
    void it("extracts tenant from the first subdomain segment", () => {
      const resolver = createResolver();

      const result = resolver.resolveFromSubdomain(
        "acme.gateway.example.com"
      );
      assert.notEqual(result, undefined);
      assert.equal(result!.source, "subdomain");
      assert.equal(result!.tenantId, "acme");
    });

    void it("returns undefined for a two-segment hostname", () => {
      const resolver = createResolver();

      const result = resolver.resolveFromSubdomain("gateway.com");
      assert.equal(result, undefined);
    });

    void it("returns undefined for localhost", () => {
      const resolver = createResolver();

      const result = resolver.resolveFromSubdomain("localhost");
      assert.equal(result, undefined);
    });

    void it("returns undefined for bare domain", () => {
      const resolver = createResolver();

      const result = resolver.resolveFromSubdomain("example.com");
      assert.equal(result, undefined);
    });

    void it("handles deeply nested subdomains", () => {
      const resolver = createResolver();

      const result = resolver.resolveFromSubdomain(
        "acme.api.internal.gateway.com"
      );
      assert.notEqual(result, undefined);
      assert.equal(result!.tenantId, "acme");
    });
  });

  // -----------------------------------------------------------------------
  // resolve (combined)
  // -----------------------------------------------------------------------

  void describe("resolve", () => {
    void it("resolves from header first", () => {
      const resolver = createResolver();
      const headers = headersFrom({ "X-Tenant-ID": "from-header" });

      const result = resolver.resolve(headers, "acme.gateway.example.com");
      assert.notEqual(result, undefined);
      assert.equal(result!.source, "header");
      assert.equal(result!.tenantId, "from-header");
    });

    void it("falls back to JWT when header is missing", () => {
      const resolver = createResolver();
      const headers = headersFrom({});
      const jwtClaims = { tenant_id: "from-jwt" };

      const result = resolver.resolve(
        headers,
        "gateway.example.com",
        jwtClaims
      );
      assert.notEqual(result, undefined);
      assert.equal(result!.source, "jwt");
      assert.equal(result!.tenantId, "from-jwt");
    });

    void it("falls back to subdomain when header and JWT are missing", () => {
      const resolver = createResolver();
      const headers = headersFrom({});

      const result = resolver.resolve(headers, "acme.gateway.example.com");
      assert.notEqual(result, undefined);
      assert.equal(result!.source, "subdomain");
      assert.equal(result!.tenantId, "acme");
    });

    void it("returns undefined when no strategy matches", () => {
      const resolver = createResolver();
      const headers = headersFrom({});

      const result = resolver.resolve(headers, "gateway.com");
      assert.equal(result, undefined);
    });

    void it("returns undefined when JWT claims are not provided and other strategies fail", () => {
      const resolver = createResolver();
      const headers = headersFrom({});

      const result = resolver.resolve(headers, "localhost");
      assert.equal(result, undefined);
    });
  });
});
