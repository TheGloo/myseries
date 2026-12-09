import Link from "next/link";

import { SearchForm } from "@/components/SearchForm";
import { getCurrentUser } from "@/lib/session";

import styles from "./page.module.css";

export default async function HomePage() {
  const user = await getCurrentUser();

  return (
    <main>
      <section className={styles.hero} aria-labelledby="home-title">
        <h1 id="home-title" className={styles.title}>
          MySeries
        </h1>
        <p className={styles.lead}>
          Erstelle Watchlists für Filme und Serien, erhalte Alerts, sobald neuer Content erscheint,
          und schau dir die Profile deiner Freunde an.
        </p>
        <div className={styles.search}>
          <SearchForm size="large" />
        </div>
      </section>

      {user ? (
        <nav aria-label="Schnellzugriff" className={styles.quick}>
          <Link href="/watchlists" className={`card ${styles.quickLink}`}>
            <span className={styles.quickTitle}>Meine Watchlists</span>
            <span className={styles.quickText}>Listen verwalten und Fortschritt verfolgen</span>
          </Link>
          <Link href="/freunde" className={`card ${styles.quickLink}`}>
            <span className={styles.quickTitle}>Freunde</span>
            <span className={styles.quickText}>Profile und Watchlists deiner Freunde ansehen</span>
          </Link>
        </nav>
      ) : null}
    </main>
  );
}
