"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { BrandLogo } from "@/components/BrandLogo";
import { LogoutButton } from "@/components/LogoutButton";
import { NotificationBell } from "@/components/NotificationBell";
import { SEARCH_HREF, SEARCH_INPUT_ID } from "@/lib/search-constants";
import { profileHref } from "@/lib/users";

import styles from "./SiteHeader.module.css";

/** Für den Header nötige Angaben zum eingeloggten User. */
export type HeaderUser = {
  username: string;
};

type NavLink = {
  href: string;
  label: string;
  /** Pfad-Präfixe, ab denen der Link als aktiv gilt (Standard: `href`). */
  match?: string[];
};

type SiteHeaderNavProps = {
  user: HeaderUser | null;
};

/** Ein Link ist aktiv, wenn der aktuelle Pfad ihm entspricht oder darunter liegt. */
export function isActivePath(pathname: string | null, match: string): boolean {
  if (!pathname) {
    return false;
  }
  return pathname === match || pathname.startsWith(`${match}/`);
}

/**
 * Interaktiver Teil des Headers: Schriftzug, Navigation, Glocke und Login/Logout. Das Farbthema
 * wird unter Einstellungen → Darstellung gewählt. Die Glocke steht vor «Mein Profil».
 * Unter 768 px klappt ein Menü-Button die Navigation auf und zu (Escape schliesst und gibt den
 * Fokus an den Button zurück, ein Klick auf einen Link schliesst das Menü).
 */
export function SiteHeaderNav({ user }: SiteHeaderNavProps) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const navId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const close = () => setOpen(false);

  // Die Suche ist Teil der Startseite: «Suche» führt wie der Schriftzug auf `/` und setzt dort
  // zusätzlich den Fokus ins Suchfeld (Anker `#suche`).
  const mainLinks: NavLink[] = [{ href: SEARCH_HREF, label: "Suche", match: ["/"] }];
  const accountLinks: NavLink[] = [];
  if (user) {
    mainLinks.push(
      { href: "/watchlists", label: "Watchlists" },
      { href: "/demnaechst", label: "Demnächst" },
      { href: "/freunde", label: "Freunde" },
    );
    accountLinks.push(
      { href: profileHref(user.username), label: "Mein Profil" },
      // /profil wird unter den Einstellungen geführt (SettingsNav), daher hier mit aktiv.
      {
        href: "/einstellungen/privatsphaere",
        label: "Einstellungen",
        match: ["/einstellungen", "/profil"],
      },
    );
  } else {
    accountLinks.push(
      { href: "/login", label: "Anmelden" },
      { href: "/registrieren", label: "Registrieren" },
    );
  }

  const renderLink = ({ href, label, match }: NavLink) => {
    const active = (match ?? [href]).some((prefix) => isActivePath(pathname, prefix));
    return (
      <li key={href}>
        <Link
          href={href}
          className={styles.link}
          aria-current={active ? "page" : undefined}
          onClick={() => {
            close();
            // Schon auf der Startseite: Das Feld ist da, also direkt fokussieren. Von anderen
            // Seiten aus übernimmt das SearchSuggestions anhand des Ankers nach dem Laden.
            if (href === SEARCH_HREF) {
              document.getElementById(SEARCH_INPUT_ID)?.focus();
            }
          }}
        >
          {label}
        </Link>
      </li>
    );
  };

  return (
    <div className={styles.bar}>
      <Link
        href="/"
        className={styles.brand}
        aria-current={pathname === "/" ? "page" : undefined}
        onClick={close}
      >
        <BrandLogo className={styles.logo} />
        <span className={styles.wordmark}>MySeries</span>
      </Link>

      <button
        ref={buttonRef}
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        aria-controls={navId}
        aria-label="Menü"
        onClick={() => setOpen((value) => !value)}
      >
        <svg
          aria-hidden="true"
          focusable="false"
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
      </button>

      <nav
        id={navId}
        aria-label="Hauptnavigation"
        className={styles.nav}
        data-open={open ? "true" : "false"}
      >
        <ul className={`${styles.list} ${styles.mainList}`}>{mainLinks.map(renderLink)}</ul>
        <div className={styles.account}>
          {/* Die Glocke steht direkt links von «Mein Profil». Auf dem Handy bleibt sie neben dem
              Menü-Button sichtbar, auch wenn das Menü zu ist (siehe SiteHeader.module.css). */}
          {user ? (
            <div className={styles.bellSlot}>
              <NotificationBell />
            </div>
          ) : null}
          <ul className={`${styles.list} ${styles.accountList}`}>{accountLinks.map(renderLink)}</ul>
          {user ? (
            <div className={styles.logout}>
              <LogoutButton />
            </div>
          ) : null}
        </div>
      </nav>
    </div>
  );
}
