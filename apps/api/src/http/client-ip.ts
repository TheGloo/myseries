import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { FastifyRequest } from "fastify";

/** Header, in dem der Web-Proxy (Next.js) die echte Client-IP weitergibt. */
export const CLIENT_IP_HEADER = "x-myseries-client-ip";
/** Header mit dem gemeinsamen Secret (PROXY_SECRET), das den Web-Proxy ausweist. */
export const PROXY_SECRET_HEADER = "x-myseries-proxy-secret";

declare module "fastify" {
  interface FastifyInstance {
    /** SHA-256 von PROXY_SECRET oder null (Header x-myseries-client-ip wird dann ignoriert). */
    proxySecretDigest: Buffer | null;
  }
}

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/** Bereitet PROXY_SECRET für den Vergleich vor; das Secret selbst wird nicht aufbewahrt. */
export function digestProxySecret(secret: string | undefined): Buffer | null {
  return secret === undefined || secret === "" ? null : sha256(secret);
}

/**
 * Vergleicht den Header-Wert in konstanter Zeit mit dem Secret. Beide Seiten werden gehasht,
 * damit die Längen gleich sind und die Länge des Secrets nicht über die Laufzeit verraten wird.
 */
function hasValidProxySecret(request: FastifyRequest, digest: Buffer): boolean {
  const provided = request.headers[PROXY_SECRET_HEADER];
  if (typeof provided !== "string") return false;
  return timingSafeEqual(sha256(provided), digest);
}

/**
 * Client-IP für Rate-Limits. Die IP aus `x-myseries-client-ip` gilt nur, wenn PROXY_SECRET
 * konfiguriert ist, der Request das passende `x-myseries-proxy-secret` mitschickt und der
 * Header genau eine gültige IP enthält. Sonst `request.ip` (abhängig von TRUST_PROXY).
 */
export function getClientIp(request: FastifyRequest): string {
  const digest = request.server.proxySecretDigest;
  if (!digest || !hasValidProxySecret(request, digest)) return request.ip;
  const headerIp = request.headers[CLIENT_IP_HEADER];
  if (typeof headerIp !== "string" || isIP(headerIp) === 0) return request.ip;
  return headerIp;
}

/** Zerlegt eine IPv6-Adresse in 8 Hextets (Zone-ID und eingebettetes IPv4 werden unterstützt). */
function ipv6Hextets(ip: string): number[] {
  let address = ip.split("%")[0] ?? ip;
  const lastColon = address.lastIndexOf(":");
  const tail = address.slice(lastColon + 1);
  if (tail.includes(".")) {
    const [a = 0, b = 0, c = 0, d = 0] = tail.split(".").map(Number);
    address = `${address.slice(0, lastColon + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head = "", rest] = address.split("::");
  const parse = (part: string) => (part === "" ? [] : part.split(":").map((h) => parseInt(h, 16)));
  const front = parse(head);
  const back = rest === undefined ? [] : parse(rest);
  const zeros = new Array<number>(8 - front.length - back.length).fill(0);
  return [...front, ...zeros, ...back];
}

/**
 * Schlüssel für IP-basierte Rate-Limits. Wie der Default von @fastify/rate-limit zählen
 * IPv6-Adressen pro /64-Netz (sonst könnte ein Client beliebig viele Adressen nutzen) und
 * IPv4-mapped-Adressen als IPv4.
 */
export function clientIpKey(request: FastifyRequest): string {
  const ip = getClientIp(request);
  if (isIP(ip) !== 6) return ip.toLowerCase();
  const hextets = ipv6Hextets(ip);
  const [h0, h1, h2, h3, h4, h5, h6 = 0, h7 = 0] = hextets;
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0xffff) {
    return `${h6 >> 8}.${h6 & 0xff}.${h7 >> 8}.${h7 & 0xff}`;
  }
  return `${hextets
    .slice(0, 4)
    .map((h) => h.toString(16))
    .join(":")}::/64`;
}
