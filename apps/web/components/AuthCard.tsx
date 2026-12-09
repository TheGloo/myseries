import Link from "next/link";
import type { ReactNode } from "react";

import styles from "./AuthCard.module.css";

export interface AuthCardFooterLink {
  href: string;
  label: string;
  /** Optionaler Text vor dem Link, z. B. «Noch kein Konto?». */
  text?: string;
}

interface AuthCardProps {
  title: string;
  children: ReactNode;
  /** Optionaler Link in der Fusszeile der Karte. */
  footer?: AuthCardFooterLink;
}

const TITLE_ID = "auth-card-title";

/**
 * Zentrierte Karte für Auth- und Einzelseiten (Login, Registrierung, Passwort, E-Mail-Abmeldung,
 * 404): MySeries-Schriftzug, Titel (h1), Inhalt und optionaler Fusszeilen-Link.
 */
export function AuthCard({ title, children, footer }: AuthCardProps) {
  return (
    <main className={styles.page}>
      <section className={styles.card} aria-labelledby={TITLE_ID}>
        <p className={styles.brand}>MySeries</p>
        <h1 id={TITLE_ID} className={styles.title}>
          {title}
        </h1>
        <div className={styles.body}>{children}</div>
        {footer ? (
          <p className={styles.footer}>
            {footer.text ? <>{footer.text} </> : null}
            <Link href={footer.href}>{footer.label}</Link>
          </p>
        ) : null}
      </section>
    </main>
  );
}
