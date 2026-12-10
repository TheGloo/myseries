import Image from "next/image";
import Link from "next/link";

import type { FavoriteSeries } from "@/lib/favorite";
import { tmdbImageUrl } from "@/lib/format";

import styles from "./FavoriteSeriesCard.module.css";

interface FavoriteSeriesCardProps {
  favorite: FavoriteSeries;
  isSelf: boolean;
  displayName: string;
}

/** Lieblingsserie im Profil: grosses Poster, Jahr, Genres und (falls sichtbar) die Bewertung. */
export function FavoriteSeriesCard({ favorite, isSelf, displayName }: FavoriteSeriesCardProps) {
  const href = `/titles/${encodeURIComponent(favorite.id)}`;
  const backdrop = tmdbImageUrl(favorite.backdropPath, "w780");
  const poster = tmdbImageUrl(favorite.posterPath, "w342");
  return (
    <section aria-labelledby="profil-lieblingsserie" className={styles.card}>
      {backdrop ? (
        <Image
          src={backdrop}
          alt=""
          fill
          sizes="(min-width: 1024px) 40rem, 100vw"
          className={styles.backdrop}
        />
      ) : null}
      <div className={styles.content}>
        {poster ? (
          <Link href={href} className={styles.posterLink} tabIndex={-1} aria-hidden="true">
            <Image src={poster} alt="" width={120} height={180} className={styles.poster} />
          </Link>
        ) : null}
        <div className={styles.body}>
          <h2 id="profil-lieblingsserie" className={styles.label}>
            <svg
              className={styles.heart}
              viewBox="0 0 24 24"
              width="14"
              height="14"
              aria-hidden="true"
              focusable="false"
            >
              <path
                fill="currentColor"
                d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.1 5.3 3 1.7-1.9 3.2-3 5.3-3 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21Z"
              />
            </svg>
            {isSelf ? "Meine Lieblingsserie" : `Lieblingsserie von ${displayName}`}
          </h2>
          <Link href={href} className={styles.name}>
            {favorite.name}
          </Link>
          {favorite.year || favorite.genres.length > 0 ? (
            <p className={styles.meta}>
              {[favorite.year, ...favorite.genres].filter(Boolean).join(" · ")}
            </p>
          ) : null}
          {favorite.score !== null ? (
            <p className={styles.score}>
              <span className={styles.scoreValue}>{favorite.score}</span>
              <span className={styles.scoreMax}>/10</span>
              <span className="visually-hidden"> Punkte</span>
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
