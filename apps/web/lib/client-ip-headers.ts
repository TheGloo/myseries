import { headers } from "next/headers";

/**
 * Weitergabe der Client-IP an die API (nur serverseitig verwenden).
 *
 * Die API sieht hinter Vercel nur die IP der Vercel-Infrastruktur. Damit ihre Rate-Limits pro
 * Browser zählen, reicht das Web die Client-IP in `x-myseries-client-ip` weiter und belegt mit
 * `x-myseries-proxy-secret` (Wert aus `PROXY_SECRET`, identisch in der API), dass der Header vom
 * Web und nicht vom Browser stammt. Das Secret darf nie geloggt oder an den Browser geschickt
 * werden; es gibt deshalb bewusst keine `NEXT_PUBLIC_`-Variante.
 */

export const CLIENT_IP_HEADER = "x-myseries-client-ip";
export const PROXY_SECRET_HEADER = "x-myseries-proxy-secret";

/** Nur Zeichen aus IPv4-/IPv6-Adressen, maximal so lang wie eine IPv6-Adresse mit IPv4-Teil. */
const IP_PATTERN = /^[0-9a-fA-F:.]{2,45}$/;

/** Liest `PROXY_SECRET`; leer oder nur Leerzeichen gilt als nicht gesetzt. */
function proxySecret(): string | null {
  const secret = process.env.PROXY_SECRET?.trim();
  return secret ? secret : null;
}

/**
 * Erste Adresse aus `x-forwarded-for` (von Vercel gesetzt: Client-IP zuerst), getrimmt.
 * Liefert `null`, wenn der Header fehlt oder die Adresse nicht wie eine IP aussieht.
 */
export function clientIpFromForwardedFor(value: string | null | undefined): string | null {
  const first = value?.split(",")[0]?.trim();
  return first && IP_PATTERN.test(first) ? first : null;
}

/**
 * Header für einen API-Aufruf: beide Header, wenn eine Client-IP vorliegt und `PROXY_SECRET`
 * gesetzt ist, sonst keine.
 */
export function clientIpHeaders(clientIp: string | null): Record<string, string> {
  const secret = proxySecret();
  if (!clientIp || !secret) {
    return {};
  }
  return { [CLIENT_IP_HEADER]: clientIp, [PROXY_SECRET_HEADER]: secret };
}

/**
 * Ersetzt die Header in `target` (eingehender Request im Proxy): vom Browser gesendete Werte
 * werden immer entfernt und nur bei vorhandener IP und gesetztem `PROXY_SECRET` neu gesetzt.
 */
export function applyClientIpHeaders(target: Headers): void {
  const clientIp = clientIpFromForwardedFor(target.get("x-forwarded-for"));
  target.delete(CLIENT_IP_HEADER);
  target.delete(PROXY_SECRET_HEADER);
  for (const [name, value] of Object.entries(clientIpHeaders(clientIp))) {
    target.set(name, value);
  }
}

/**
 * Header für serverseitige API-Aufrufe aus Server Components: Client-IP aus dem eingehenden
 * Request (`headers()`). Ausserhalb eines Requests (z. B. beim Build) gibt es keine Header.
 */
export async function serverClientIpHeaders(): Promise<Record<string, string>> {
  let forwardedFor: string | null;
  try {
    forwardedFor = (await headers()).get("x-forwarded-for");
  } catch {
    return {};
  }
  return clientIpHeaders(clientIpFromForwardedFor(forwardedFor));
}
