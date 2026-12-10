import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { loginUrlFor } from "@/lib/auth";
import { tmdbImageUrl } from "@/lib/format";
import {
  deltaLabel,
  formatMinutes,
  readWeekParam,
  recapHeadline,
  type RecapTitle,
  weekdayLabel,
  weekNumberLabel,
  weekRangeLabel,
  type WeeklyRecap,
} from "@/lib/recap";
import { getRecap } from "@/lib/recap-server";

import styles from "./page.module.css";

export const metadata: Metadata = { title: "Wochenrückblick – MySeries" };

type SearchParams = Record<string, string | string[] | undefined>;

function weekHref(week: string): string {
  return `/rueckblick?week=${encodeURIComponent(week)}`;
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className={styles.tile}>
      <dt className={styles.tileLabel}>{label}</dt>
      <dd className={styles.tileValue}>{value}</dd>
      {note ? <dd className={styles.tileNote}>{note}</dd> : null}
    </div>
  );
}

function DayChart({ recap }: { recap: WeeklyRecap }) {
  const totals = recap.days.map((day) => day.episodes + day.movies);
  const max = Math.max(0, ...totals);
  return (
    <ol className={styles.chart} aria-label="Geschaut pro Tag">
      {recap.days.map((day, index) => {
        const total = totals[index] ?? 0;
        const height = max > 0 ? Math.max(Math.round((total / max) * 100), total > 0 ? 6 : 0) : 0;
        const best = max > 0 && total === max;
        const label = `${weekdayLabel(day.date, "long")}: ${day.episodes} Episoden, ${day.movies} Filme`;
        return (
          <li key={day.date} className={styles.day} aria-label={label} title={label}>
            <span className={styles.count} aria-hidden="true">
              {total > 0 ? total : ""}
            </span>
            <span className={styles.track}>
              <span
                className={best ? `${styles.bar} ${styles.best}` : styles.bar}
                style={{ height: `${height}%` }}
              />
            </span>
            <span className={styles.weekday} aria-hidden="true">
              {weekdayLabel(day.date)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function PosterRow({ titles, label }: { titles: RecapTitle[]; label: string }) {
  return (
    <ul className={styles.posters} aria-label={label}>
      {titles.map((title) => {
        const poster = tmdbImageUrl(title.posterPath, "w185");
        return (
          <li key={title.id}>
            <Link href={`/titles/${encodeURIComponent(title.id)}`} className={styles.posterItem}>
              {poster ? (
                <Image src={poster} alt="" width={92} height={138} className={styles.smallPoster} />
              ) : (
                <span className={styles.smallPlaceholder} aria-hidden="true" />
              )}
              <span className={styles.posterName}>{title.name}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Wochenrückblick (geschützt: der Proxy leitet ohne Session-Cookie auf /login um). */
export default async function RecapPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const week = readWeekParam((await searchParams).week);
  const recap = await getRecap(week);
  if (recap === null) {
    redirect(loginUrlFor(week ? weekHref(week) : "/rueckblick"));
  }
  if (recap === "not-found") {
    notFound();
  }
  if (recap === undefined) {
    return (
      <main className={styles.page}>
        <h1 className={styles.title}>Wochenrückblick</h1>
        <p role="alert" className="error">
          Der Rückblick konnte gerade nicht geladen werden. Bitte versuche es später erneut.
        </p>
      </main>
    );
  }

  const empty = recap.episodes === 0 && recap.movies === 0;
  return (
    <main className={styles.page}>
      <header className={styles.hero}>
        <p className={styles.eyebrow}>
          {weekNumberLabel(recap.week)} · {weekRangeLabel(recap.weekStart)}
        </p>
        <h1 className={styles.title}>Wochenrückblick</h1>
        <p className={styles.headline}>{recapHeadline(recap)}</p>
        <nav aria-label="Wochen" className={styles.weekNav}>
          <Link href={weekHref(recap.previousWeek)} className="btn btn-secondary">
            ← Vorwoche
          </Link>
          {recap.nextWeek ? (
            <Link
              href={recap.isCurrentWeek ? "/rueckblick" : weekHref(recap.nextWeek)}
              className="btn btn-secondary"
            >
              Nächste Woche →
            </Link>
          ) : null}
        </nav>
      </header>

      <dl className={styles.tiles}>
        <Tile
          label="Episoden"
          value={String(recap.episodes)}
          note={deltaLabel(recap.episodes, recap.previous.episodes)}
        />
        <Tile
          label="Filme"
          value={String(recap.movies)}
          note={deltaLabel(recap.movies, recap.previous.movies)}
        />
        <Tile label="Sehzeit" value={formatMinutes(recap.minutes)} note="geschätzt" />
        <Tile
          label="Tage in Folge"
          value={String(recap.streakDays)}
          note={recap.streakDays > 0 ? "aktuelle Serie" : "heute starten?"}
        />
      </dl>

      <section aria-labelledby="rueckblick-tage" className={`card ${styles.panel}`}>
        <h2 id="rueckblick-tage" className={styles.panelTitle}>
          Pro Tag
        </h2>
        <DayChart recap={recap} />
      </section>

      {recap.topSeries.length > 0 ? (
        <section aria-labelledby="rueckblick-top" className={styles.section}>
          <h2 id="rueckblick-top" className={styles.sectionTitle}>
            Am meisten geschaut
          </h2>
          <ol className={styles.top}>
            {recap.topSeries.map((series, index) => {
              const poster = tmdbImageUrl(series.posterPath, "w185");
              return (
                <li key={series.id} className={`card ${styles.topItem}`}>
                  <span className={styles.rank} aria-hidden="true">
                    {index + 1}
                  </span>
                  {poster ? (
                    <Image
                      src={poster}
                      alt=""
                      width={64}
                      height={96}
                      className={styles.topPoster}
                    />
                  ) : (
                    <span className={styles.topPlaceholder} aria-hidden="true" />
                  )}
                  <span className={styles.topBody}>
                    <Link
                      href={`/titles/${encodeURIComponent(series.id)}`}
                      className={styles.topName}
                    >
                      {series.name}
                    </Link>
                    <span className={styles.topCount}>
                      {series.episodes === 1 ? "1 Episode" : `${series.episodes} Episoden`}
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      ) : null}

      {recap.finishedSeries.length > 0 ? (
        <section aria-labelledby="rueckblick-fertig" className={styles.section}>
          <h2 id="rueckblick-fertig" className={styles.sectionTitle}>
            Fertig geschaut
          </h2>
          <PosterRow titles={recap.finishedSeries} label="Fertig geschaute Serien" />
        </section>
      ) : null}

      {recap.moviesWatched.length > 0 ? (
        <section aria-labelledby="rueckblick-filme" className={styles.section}>
          <h2 id="rueckblick-filme" className={styles.sectionTitle}>
            Filme
          </h2>
          <PosterRow titles={recap.moviesWatched} label="Gesehene Filme" />
        </section>
      ) : null}

      {empty ? (
        <p className={`card ${styles.empty}`}>
          Markiere Episoden als gesehen oder setze Filme auf «Gesehen», dann erscheinen sie hier.{" "}
          <Link href="/watchlists">Zu den Watchlists</Link>
        </p>
      ) : null}
    </main>
  );
}
