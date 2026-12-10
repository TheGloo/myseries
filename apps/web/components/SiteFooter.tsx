import Image from "next/image";

import styles from "./SiteFooter.module.css";

export const TMDB_ATTRIBUTION =
  "This product uses the TMDB API but is not endorsed or certified by TMDB.";

/** Footer mit Schriftzug und der von TMDB verlangten Attribution (Logo und Hinweis). */
export function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <div className={styles.identity}>
          <p className={styles.brand}>MySeries</p>
          <p className={styles.tagline}>Watchlists, Alerts und Freunde für Filme und Serien.</p>
        </div>
        <div className={styles.attribution}>
          <a
            href="https://www.themoviedb.org/"
            target="_blank"
            rel="noopener noreferrer"
            className={styles.logo}
          >
            <Image src="/tmdb-logo.svg" alt="The Movie Database (TMDB)" width={48} height={35} />
          </a>
          <p className={styles.notice}>
            {TMDB_ATTRIBUTION}{" "}
            <a href="https://www.themoviedb.org/" target="_blank" rel="noopener noreferrer">
              themoviedb.org
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
