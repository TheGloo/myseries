import type { FastifyRequest } from "fastify";
import { describe, expect, it } from "vitest";
import {
  CLIENT_IP_HEADER,
  PROXY_SECRET_HEADER,
  clientIpKey,
  digestProxySecret,
  getClientIp,
} from "./client-ip.js";

const SECRET = "s".repeat(64);
const REQUEST_IP = "10.0.0.1";

function fakeRequest(
  headers: Record<string, string | string[] | undefined>,
  proxySecret: string | null = SECRET,
  ip = REQUEST_IP,
): FastifyRequest {
  return {
    ip,
    headers,
    server: { proxySecretDigest: digestProxySecret(proxySecret ?? undefined) },
  } as unknown as FastifyRequest;
}

describe("getClientIp", () => {
  it("übernimmt die Header-IP bei gültigem Secret", () => {
    const request = fakeRequest({
      [CLIENT_IP_HEADER]: "203.0.113.7",
      [PROXY_SECRET_HEADER]: SECRET,
    });
    expect(getClientIp(request)).toBe("203.0.113.7");
  });

  it("akzeptiert auch IPv6 im Header", () => {
    const request = fakeRequest({
      [CLIENT_IP_HEADER]: "2001:db8::7",
      [PROXY_SECRET_HEADER]: SECRET,
    });
    expect(getClientIp(request)).toBe("2001:db8::7");
  });

  it("verwendet request.ip bei falschem Secret", () => {
    const request = fakeRequest({
      [CLIENT_IP_HEADER]: "203.0.113.7",
      [PROXY_SECRET_HEADER]: `${SECRET.slice(1)}x`,
    });
    expect(getClientIp(request)).toBe(REQUEST_IP);
  });

  it("verwendet request.ip ohne Secret-Header", () => {
    const request = fakeRequest({ [CLIENT_IP_HEADER]: "203.0.113.7" });
    expect(getClientIp(request)).toBe(REQUEST_IP);
  });

  it("ignoriert den Header, wenn PROXY_SECRET nicht gesetzt ist", () => {
    const request = fakeRequest(
      { [CLIENT_IP_HEADER]: "203.0.113.7", [PROXY_SECRET_HEADER]: SECRET },
      null,
    );
    expect(getClientIp(request)).toBe(REQUEST_IP);

    const empty = fakeRequest({ [CLIENT_IP_HEADER]: "203.0.113.7", [PROXY_SECRET_HEADER]: "" }, "");
    expect(getClientIp(empty)).toBe(REQUEST_IP);
  });

  it.each([
    ["keine IP", "kein-ip-wert"],
    ["mehrere IPs", "203.0.113.7, 203.0.113.8"],
    ["leer", ""],
    ["Array", ["203.0.113.7", "203.0.113.8"]],
    ["fehlend", undefined],
  ])("verwendet request.ip bei ungültiger Header-IP (%s)", (_name, value) => {
    const request = fakeRequest({ [CLIENT_IP_HEADER]: value, [PROXY_SECRET_HEADER]: SECRET });
    expect(getClientIp(request)).toBe(REQUEST_IP);
  });

  it("wirft nicht bei Secrets anderer Länge oder mehrfachem Secret-Header", () => {
    for (const provided of ["", "kurz", SECRET.repeat(3), [SECRET, SECRET]]) {
      const request = fakeRequest({
        [CLIENT_IP_HEADER]: "203.0.113.7",
        [PROXY_SECRET_HEADER]: provided,
      });
      expect(() => getClientIp(request)).not.toThrow();
      expect(getClientIp(request)).toBe(REQUEST_IP);
    }
  });
});

describe("clientIpKey", () => {
  const keyFor = (ip: string) => clientIpKey(fakeRequest({}, null, ip));

  it("lässt IPv4 unverändert", () => {
    expect(keyFor("203.0.113.7")).toBe("203.0.113.7");
  });

  it("fasst IPv6 pro /64-Netz zusammen", () => {
    expect(keyFor("2001:db8:1:2:aaaa::1")).toBe("2001:db8:1:2::/64");
    expect(keyFor("2001:DB8:1:2:bbbb::2")).toBe("2001:db8:1:2::/64");
    expect(keyFor("2001:db8:1:3::1")).toBe("2001:db8:1:3::/64");
    expect(keyFor("::1")).toBe("0:0:0:0::/64");
  });

  it("behandelt IPv4-mapped-Adressen als IPv4", () => {
    expect(keyFor("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(keyFor("::ffff:cb00:7107")).toBe("203.0.113.7");
  });

  it("verwendet die Header-IP bei gültigem Secret", () => {
    const request = fakeRequest({
      [CLIENT_IP_HEADER]: "2001:db8:1:2::9",
      [PROXY_SECRET_HEADER]: SECRET,
    });
    expect(clientIpKey(request)).toBe("2001:db8:1:2::/64");
  });
});
