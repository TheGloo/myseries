import { describe, expect, it } from "vitest";

import {
  contentSecurityPolicy,
  DEVELOPMENT_SERVER_PHASE,
  headersForPath,
  securityHeaders,
} from "./security-headers";

const PROD = "phase-production-server";

function directives(csp: string): Map<string, string[]> {
  return new Map(
    csp.split(";").map((part) => {
      const [name, ...values] = part.trim().split(/\s+/);
      return [name ?? "", values];
    }),
  );
}

describe("securityHeaders", () => {
  it("sendet auf / CSP, nosniff und strict-origin-when-cross-origin", () => {
    const headers = headersForPath(securityHeaders(PROD), "/");
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");

    const csp = directives(headers["Content-Security-Policy"] ?? "");
    expect(csp.get("default-src")).toEqual(["'self'"]);
    expect(csp.get("script-src")).toEqual(["'self'", "'unsafe-inline'"]);
    expect(csp.get("style-src")).toEqual(["'self'", "'unsafe-inline'"]);
    expect(csp.get("img-src")).toEqual([
      "'self'",
      "data:",
      "blob:",
      "https://image.tmdb.org",
      "https:",
    ]);
    expect(csp.get("font-src")).toEqual(["'self'"]);
    expect(csp.get("connect-src")).toEqual(["'self'"]);
    expect(csp.get("object-src")).toEqual(["'none'"]);
    expect(csp.get("base-uri")).toEqual(["'self'"]);
    expect(csp.get("form-action")).toEqual(["'self'"]);
    expect(csp.get("frame-ancestors")).toEqual(["'none'"]);
  });

  it("sendet auf /passwort-neu Referrer-Policy no-referrer und dieselbe CSP", () => {
    const rules = securityHeaders(PROD);
    const reset = headersForPath(rules, "/passwort-neu");
    expect(reset["Referrer-Policy"]).toBe("no-referrer");
    expect(reset["X-Content-Type-Options"]).toBe("nosniff");
    expect(reset["Content-Security-Policy"]).toBe(contentSecurityPolicy(false));
    // Die strengere Regel muss nach der globalen stehen (spätere Regel gewinnt in Next).
    expect(rules.at(-1)?.source).toBe("/passwort-neu");
  });

  it("andere Seiten behalten strict-origin-when-cross-origin", () => {
    const headers = headersForPath(securityHeaders(PROD), "/passwort-vergessen");
    expect(headers["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
  });

  it("erlaubt im Dev-Server zusätzlich unsafe-eval und WebSockets", () => {
    const headers = headersForPath(securityHeaders(DEVELOPMENT_SERVER_PHASE), "/");
    const csp = directives(headers["Content-Security-Policy"] ?? "");
    expect(csp.get("script-src")).toContain("'unsafe-eval'");
    expect(csp.get("connect-src")).toEqual(["'self'", "ws:", "wss:"]);
  });

  it("Produktion enthält weder unsafe-eval noch ws:", () => {
    const csp = contentSecurityPolicy(false);
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toContain("ws:");
  });
});
