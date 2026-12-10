import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { loginUrlFor } from "@/lib/auth";
import { formatDate, tmdbImageUrl, typeLabel } from "@/lib/format";
import { SEARCH_HREF } from "@/lib/search-constants";
import {
  dateParts,
  describeEntry,
  groupByMonth,
  longDate,
  monthLabel,
  relativeDay,
  type UpcomingEntry,
} from "@/lib/upcoming";
import { getUpcoming } from "@/lib/upcoming-server";

import styles from "./page.module.css";

export const metadata: Metadata = { title: "Demnächst – MySeries" };

function entryKey(entry: UpcomingEntry): string {
  return `${entry.date}-${entry.kind}-${entry.title.id}-${entry.seasonNumber ?? ""}`;
}

function Entry({ entry, today }: { entry: UpcomingEntry; today: string }) {
  const parts = dateParts(entry.date);
  const relative = relativeDay(entry.date, today);
  const poster = tmdbImageUrl(entry.title.posterPath, "w92");
  const href = `/titles/${entry.title.id}`;
  return (
    <li className={styles.entry}>
      <time dateTime={entry.date} className={styles.date} aria-label={longDate(entry.date)}>
        <span className={styles.weekday} aria-hidden="true">
          {parts.weekday}
        </span>
        <span className={styles.day} aria-hidden="true">
          {parts.day}
        </span>
        <span className={styles.monthShort} aria-hidden="true">
          {parts.month}
        </span>
      </time>
      <Link href={href} className={styles.posterLink} tabIndex={-1} aria-hidden="true">
        {poster ? (
          <Image src={poster} alt="" width={46} height={69} className={styles.poster} />
        ) : (
          <span className={styles.placeholder} />
        )}
      </Link>
      <div className={styles.body}>
        <p className={styles.meta}>
          <span
            className={entry.title.type === "movie" ? "badge badge-accent" : "badge badge-primary"}
          >
            {typeLabel(entry.title.type)}
          </span>
          {relative ? <span className={styles.relative}>{relative}</span> : null}
        </p>
        <Link href={href} className={styles.name}>
          {entry.title.name}
        </Link>
        <p className={styles.description}>{describeEntry(entry)}</p>
      </div>
    </li>
  );
}

/**
 * «Demnächst» (geschützt: der Proxy leitet ohne Session-Cookie auf /login um): kommende Episoden,
 * Kinostarts und digitale Termine der Titel in den eigenen Watchlists, nach Monat gruppiert.
 */
export default async function UpcomingPage() {
  const result = await getUpcoming();
  if (result === null) {
    // Cookie vorhanden, aber Session ungültig oder abgelaufen.
    redirect(loginUrlFor("/demnaechst"));
  }

  return (
    <main className={styles.page}>
      <h1 className={styles.title}>Demnächst</h1>
      <p className={styles.lead}>
        Kommende Episoden, Kinostarts und digitale Termine der Filme und Serien in deinen Watchlists
        {result ? ` bis ${formatDate(result.until)}` : ""}.
      </p>
      {result === undefined ? (
        <p role="alert" className={`card ${styles.state} ${styles.error}`}>
          Die Termine konnten nicht geladen werden. Bitte versuche es später erneut.
        </p>
      ) : result.entries.length === 0 ? (
        <div className={`card ${styles.state}`}>
          <p className={styles.stateTitle}>Keine angekündigten Termine.</p>
          <p className={styles.stateText}>
            Sobald für Titel in deinen Watchlists neue Episoden oder Starttermine bekannt sind,
            erscheinen sie hier. <Link href={SEARCH_HREF}>Titel suchen</Link>
          </p>
        </div>
      ) : (
        groupByMonth(result.entries).map((group) => (
          <section
            key={group.month}
            aria-labelledby={`month-${group.month}`}
            className={styles.group}
          >
            <h2 id={`month-${group.month}`} className={styles.monthTitle}>
              {monthLabel(`${group.month}-01`)}
            </h2>
            <ol className={styles.list}>
              {group.entries.map((entry) => (
                <Entry key={entryKey(entry)} entry={entry} today={result.from} />
              ))}
            </ol>
          </section>
        ))
      )}
    </main>
  );
}
