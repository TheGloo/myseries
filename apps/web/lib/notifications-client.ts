/**
 * Benachrichtigungen aus dem Browser über den Proxy `/api/notifications...` (Session-Cookie wird
 * mitgesendet).
 */

import { requestApi } from "@/lib/auth-client";
import type { NotificationPage } from "@/lib/notifications";

const BASE = "/api/notifications";

export function fetchUnreadCount() {
  return requestApi<{ count: number }>("GET", `${BASE}/unread-count`);
}

export function fetchUnreadNotifications(cursor?: string) {
  const query = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
  return requestApi<NotificationPage>("GET", `${BASE}?unread=1${query}`);
}

export function markNotificationRead(id: string) {
  return requestApi<undefined>("POST", `${BASE}/${encodeURIComponent(id)}/read`);
}

export function markAllNotificationsRead() {
  return requestApi<undefined>("POST", `${BASE}/read-all`);
}
