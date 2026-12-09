"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { isActivePath } from "@/components/SiteHeaderNav";

import styles from "./SettingsNav.module.css";

type SettingsLink = { href: string; label: string };

/** Unterseiten der Einstellungen (bestehende Routen; das Profil liegt unter /profil). */
export const SETTINGS_LINKS: readonly SettingsLink[] = [
  { href: "/profil", label: "Profil" },
  { href: "/einstellungen/benachrichtigungen", label: "Benachrichtigungen" },
  { href: "/einstellungen/privatsphaere", label: "Privatsphäre" },
];

/**
 * Unternavigation der Einstellungen: ab 768px seitlich, darunter als horizontal scrollbare
 * Tab-Leiste. Der aktive Eintrag trägt aria-current="page".
 */
export function SettingsNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Einstellungen" className={styles.nav}>
      <ul className={styles.list}>
        {SETTINGS_LINKS.map((link) => {
          const active = isActivePath(pathname, link.href);
          return (
            <li key={link.href} className={styles.item}>
              <Link
                href={link.href}
                className={styles.link}
                aria-current={active ? "page" : undefined}
              >
                {link.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
