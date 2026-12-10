"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

import { isActivePath } from "@/components/SiteHeaderNav";

import styles from "./SettingsNav.module.css";

type SettingsLink = { href: string; label: string };

/** Unterseiten der Einstellungen (bestehende Routen; das Profil liegt unter /profil). */
export const SETTINGS_LINKS: readonly SettingsLink[] = [
  { href: "/profil", label: "Profil" },
  { href: "/einstellungen/benachrichtigungen", label: "Benachrichtigungen" },
  { href: "/einstellungen/privatsphaere", label: "Privatsphäre" },
  { href: "/einstellungen/darstellung", label: "Darstellung" },
  { href: "/einstellungen/konto", label: "Konto" },
];

/**
 * Unternavigation der Einstellungen: ab 768px seitlich, darunter als horizontal scrollbare
 * Tab-Leiste. Der aktive Eintrag trägt aria-current="page".
 */
export function SettingsNav() {
  const pathname = usePathname();
  const listRef = useRef<HTMLUListElement>(null);

  // Auf schmalen Screens den aktiven Eintrag in den sichtbaren Teil der Leiste holen (nur die
  // Leiste scrollt horizontal, nicht die Seite).
  useEffect(() => {
    const list = listRef.current;
    const active = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!list || !active) {
      return;
    }
    const listBox = list.getBoundingClientRect();
    const box = active.getBoundingClientRect();
    if (box.left < listBox.left || box.right > listBox.right) {
      list.scrollLeft += box.left - listBox.left - (listBox.width - box.width) / 2;
    }
  }, [pathname]);

  return (
    <nav aria-label="Einstellungen" className={styles.nav}>
      <ul ref={listRef} className={styles.list}>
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
