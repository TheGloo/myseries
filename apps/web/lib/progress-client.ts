/**
 * Episodenfortschritt aus dem Browser über den Proxy `/api/me/progress/...` (Session-Cookie wird
 * mitgesendet). Schreibende Routen sind idempotent und liefern 204.
 */

import type { AuthRequestError } from "@/lib/auth";
import { requestApi } from "@/lib/auth-client";
import type { UpNextItem } from "@/lib/up-next";

const BASE = "/api/me/progress";

function titleUrl(titleId: string): string {
  return `${BASE}/titles/${encodeURIComponent(titleId)}`;
}

function episodeUrl(episodeId: string): string {
  return `${BASE}/episodes/${encodeURIComponent(episodeId)}`;
}

function seasonUrl(titleId: string, seasonNumber: number): string {
  return `${titleUrl(titleId)}/seasons/${seasonNumber}`;
}

export function fetchTitleProgress(titleId: string) {
  return requestApi<{ watchedEpisodeIds: string[] }>("GET", titleUrl(titleId));
}

/** «Weiterschauen» neu laden (z. B. nachdem eine Episode als gesehen markiert wurde). */
export function fetchUpNext() {
  return requestApi<{ items?: UpNextItem[] }>("GET", `${BASE}/up-next`);
}

export function setEpisodeWatched(episodeId: string, watched: boolean) {
  return requestApi<undefined>(watched ? "PUT" : "DELETE", episodeUrl(episodeId));
}

export function setSeasonWatched(titleId: string, seasonNumber: number, watched: boolean) {
  return requestApi<undefined>(watched ? "PUT" : "DELETE", seasonUrl(titleId, seasonNumber));
}

/** Deutsche Fehlermeldung für fehlgeschlagene Änderungen am Episodenfortschritt. */
export function progressErrorMessage(error: AuthRequestError): string {
  switch (error.status) {
    case 0:
      return "Der Server ist nicht erreichbar. Bitte prüfe deine Verbindung und versuche es erneut.";
    case 401:
      return "Deine Sitzung ist abgelaufen. Bitte melde dich erneut an.";
    case 404:
      return "Die Episode oder Staffel wurde nicht gefunden. Bitte lade die Seite neu.";
    case 429:
      return "Zu viele Anfragen. Bitte warte einen Moment und versuche es erneut.";
    default:
      return "Der Fortschritt konnte nicht gespeichert werden. Bitte versuche es später erneut.";
  }
}
