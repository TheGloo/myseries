"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { type AppNotification, formatBadgeCount, notificationText } from "@/lib/notifications";
import {
  fetchUnreadCount,
  fetchUnreadNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/notifications-client";

import styles from "./NotificationBell.module.css";

/** Intervall, in dem der Zähler neu geladen wird. */
export const POLL_INTERVAL_MS = 60_000;

type ListState =
  | { status: "idle" | "loading" }
  | { status: "error" }
  | { status: "ready"; notifications: AppNotification[] };

/**
 * Glocke im Header (nur für eingeloggte User): Zähler der ungelesenen Benachrichtigungen
 * (Polling alle 60 s und beim Fensterfokus) und Dropdown mit den ungelesenen Einträgen.
 */
export function NotificationBell() {
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<ListState>({ status: "idle" });
  const [markAllFailed, setMarkAllFailed] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const mountedRef = useRef(true);

  const refreshCount = useCallback(() => {
    void fetchUnreadCount().then((result) => {
      if (mountedRef.current && result.ok && typeof result.data?.count === "number") {
        setCount(result.data.count);
      }
    });
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    refreshCount();
    const timer = window.setInterval(refreshCount, POLL_INTERVAL_MS);
    window.addEventListener("focus", refreshCount);
    return () => {
      mountedRef.current = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshCount);
    };
  }, [refreshCount]);

  // Dropdown bei Klick ausserhalb oder Escape schliessen.
  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  async function loadList() {
    setList({ status: "loading" });
    const result = await fetchUnreadNotifications();
    if (result.ok && result.data) {
      setList({ status: "ready", notifications: result.data.notifications });
    } else {
      setList({ status: "error" });
    }
  }

  function toggle() {
    const next = !open;
    setOpen(next);
    setMarkAllFailed(false);
    if (next) {
      void loadList();
      refreshCount();
    }
  }

  function handleItemClick(notification: AppNotification) {
    setList((current) =>
      current.status === "ready"
        ? {
            status: "ready",
            notifications: current.notifications.filter((n) => n.id !== notification.id),
          }
        : current,
    );
    setCount((current) => Math.max(0, current - 1));
    setOpen(false);
    void markNotificationRead(notification.id);
  }

  async function handleMarkAll() {
    setMarkAllFailed(false);
    const result = await markAllNotificationsRead();
    if (result.ok) {
      setCount(0);
      setList({ status: "ready", notifications: [] });
    } else {
      setMarkAllFailed(true);
    }
  }

  const badge = formatBadgeCount(count);
  const label = count > 0 ? `Benachrichtigungen (${badge ?? ""} ungelesen)` : "Benachrichtigungen";

  return (
    <div className={styles.bell} ref={containerRef}>
      <button
        type="button"
        className={`btn btn-text ${styles.bellButton}`}
        aria-label={label}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={toggle}
      >
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none">
          <path
            d="M12 3a6 6 0 0 0-6 6v3.5L4 16h16l-2-3.5V9a6 6 0 0 0-6-6Zm-2 15a2 2 0 0 0 4 0"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {badge ? (
          <span className={styles.badge} data-testid="notification-badge">
            {badge}
          </span>
        ) : null}
      </button>
      {open ? (
        <div id={panelId} className={styles.panel} role="region" aria-label="Benachrichtigungen">
          <div className={styles.panelHeader}>
            <strong>Benachrichtigungen</strong>
            {list.status === "ready" && list.notifications.length > 0 ? (
              <button
                type="button"
                className={`btn btn-text ${styles.markAll}`}
                onClick={handleMarkAll}
              >
                Alle als gelesen markieren
              </button>
            ) : null}
          </div>
          {markAllFailed ? (
            <p role="alert" className={styles.error}>
              Die Benachrichtigungen konnten nicht als gelesen markiert werden.
            </p>
          ) : null}
          {list.status === "loading" || list.status === "idle" ? (
            <p className={styles.empty}>Wird geladen …</p>
          ) : null}
          {list.status === "error" ? (
            <p role="alert" className={styles.error}>
              Die Benachrichtigungen konnten nicht geladen werden.
            </p>
          ) : null}
          {list.status === "ready" && list.notifications.length === 0 ? (
            <p className={styles.empty}>Keine ungelesenen Benachrichtigungen.</p>
          ) : null}
          {list.status === "ready" && list.notifications.length > 0 ? (
            <ul className={styles.list}>
              {list.notifications.map((notification) => (
                <li key={notification.id}>
                  <Link
                    href={`/titles/${encodeURIComponent(notification.title.id)}`}
                    onClick={() => handleItemClick(notification)}
                  >
                    {notificationText(notification)}
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
