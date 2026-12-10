"use client";

import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";

import { formatDate, releaseYear, tmdbImageUrl } from "@/lib/format";
import { fetchUserRatings, formatAverage, type UserRatings } from "@/lib/ratings";
import { type Activity, fetchUserActivity } from "@/lib/user-activity";
import {
  type ActivityWeek,
  fetchUserProfile,
  fetchUserStats,
  fetchUserWatchlists,
  formatHours,
  formatNumber,
  relationLabel,
  type SharedWatchlist,
  sharedWatchlistHref,
  type UserProfile as Profile,
  type UserStats,
} from "@/lib/users";

import { Avatar } from "./Avatar";
import { FavoriteSeriesCard } from "./FavoriteSeriesCard";
import { NowWatchingCard } from "./NowWatchingCard";
import { UserActivity } from "./UserActivity";
import { PosterGrid, type PosterGridItem } from "./PosterGrid";
import { PosterPreview } from "./PosterPreview";
import { ProfileNotFound } from "./ProfileNotFound";
import { ScoreBadge } from "./Rating";
import styles from "./UserProfile.module.css";

interface UserProfileProps {
  /** Benutzername aus der URL. */
  username: string;
  /** Benutzername des eingeloggten Betrachters, `null` für anonyme Besucher. */
  viewerUsername: string | null;
}

type LoadState =
  | { kind: "loading" }
  | { kind: "not-found" }
  | { kind: "error" }
  | {
      kind: "loaded";
      profile: Profile;
      /** Stats des Profils: `null` ohne Freigabe, `"error"` wenn das Laden scheiterte. */
      stats: UserStats | null | "error";
      /** Eigene Stats für den Vergleich (nur eingeloggt, fremdes Profil, Stats lesbar). */
      ownStats: UserStats | null;
      /** Freigegebene Listen (nur fremde Profile): `null` ohne Freigabe, `"error"` bei Fehler. */
      watchlists: SharedWatchlist[] | null | "error";
      /** Bewertungen (folgen der Watchlist-Freigabe): `null` ohne Freigabe oder bei Fehler. */
      ratings: UserRatings | null;
      /** «Zuletzt geschaut»: `null` ohne Freigabe oder bei Fehler. */
      activity: Activity[] | null;
    };

async function loadProfile(username: string, viewerUsername: string | null): Promise<LoadState> {
  const profileResult = await fetchUserProfile(username);
  if (!profileResult.ok) {
    const { status } = profileResult.error;
    return status === 404 || status === 403 || status === 400
      ? { kind: "not-found" }
      : { kind: "error" };
  }
  const profile = profileResult.data;
  const canStats = profile.can?.stats === true;
  // Eigene Listen werden nicht read-only geladen; das Profil verlinkt auf /watchlists.
  const loadLists = profile.can?.watchlists === true && !profile.isSelf;
  const compare = canStats && viewerUsername !== null && !profile.isSelf;
  const loadActivity = canStats || profile.can?.watchlists === true;
  const [statsResult, ownResult, listsResult, ratingsResult, activityResult] = await Promise.all([
    canStats ? fetchUserStats(profile.username) : Promise.resolve(null),
    compare ? fetchUserStats(viewerUsername) : Promise.resolve(null),
    loadLists ? fetchUserWatchlists(profile.username) : Promise.resolve(null),
    profile.can?.watchlists === true ? fetchUserRatings(profile.username) : Promise.resolve(null),
    loadActivity ? fetchUserActivity(profile.username) : Promise.resolve(null),
  ]);
  return {
    kind: "loaded",
    profile,
    stats: statsResult === null ? null : statsResult.ok ? statsResult.data : "error",
    ownStats: ownResult?.ok ? ownResult.data : null,
    watchlists: listsResult === null ? null : listsResult.ok ? listsResult.data : "error",
    ratings: ratingsResult?.ok ? ratingsResult.data : null,
    activity: activityResult?.ok ? activityResult.data : null,
  };
}

function ProfileHeader({ profile, loggedIn }: { profile: Profile; loggedIn: boolean }) {
  const memberSince = formatDate(profile.memberSince);
  return (
    <header className={styles.header}>
      <Avatar
        name={profile.displayName}
        username={profile.username}
        src={profile.avatarUrl}
        size="lg"
      />
      <div className={styles.headerText}>
        <h1 className={styles.name}>{profile.displayName}</h1>
        <p className={styles.username}>@{profile.username}</p>
        {memberSince ? <p className={styles.meta}>Mitglied seit {memberSince}</p> : null}
        {profile.isSelf ? (
          <p className={styles.relation}>
            <span className="badge badge-accent">Das ist dein Profil.</span>{" "}
            <Link className="btn btn-secondary" href="/profil">
              Profil bearbeiten
            </Link>
          </p>
        ) : loggedIn ? (
          <p className={styles.relation}>
            <span className="badge">{relationLabel(profile.relation)}</span>
          </p>
        ) : null}
      </div>
    </header>
  );
}

/** Gestaltete Hinweisfläche für leere Zustände. */
function EmptyState({ children }: { children: ReactNode }) {
  return <p className={styles.empty}>{children}</p>;
}

function weekLabel(week: ActivityWeek): string {
  const match = /-W(\d{2})$/.exec(week.week);
  return match ? `KW ${Number(match[1])}` : week.week;
}

function ActivityChart({ activity }: { activity: ActivityWeek[] }) {
  const max = Math.max(0, ...activity.map((week) => week.episodes + week.movies));
  if (activity.length === 0) {
    return <EmptyState>Keine Aktivität.</EmptyState>;
  }
  return (
    <ol className={styles.chart} aria-label="Aktivität der letzten 12 Wochen">
      {activity.map((week) => {
        const total = week.episodes + week.movies;
        const height = max > 0 ? Math.round((total / max) * 100) : 0;
        const label = `${weekLabel(week)}: ${week.episodes} Episoden, ${week.movies} Filme`;
        return (
          <li key={week.week} className={styles.week} title={label} aria-label={label}>
            <span className={styles.barTrack}>
              <span className={styles.bar} style={{ height: `${height}%` }} />
            </span>
            <span className={styles.weekLabel} aria-hidden="true">
              {weekLabel(week).replace("KW ", "")}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function StatTile({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.tile}>
      <dt className={styles.tileLabel}>{label}</dt>
      <dd className={styles.tileValue}>{children}</dd>
    </div>
  );
}

function StatsSection({ stats }: { stats: UserStats }) {
  return (
    <section aria-labelledby="profil-stats" className={styles.section}>
      <h2 id="profil-stats" className={styles.sectionTitle}>
        Statistiken
      </h2>
      <dl className={styles.tiles}>
        <StatTile label="Filme gesehen">{formatNumber(stats.moviesWatched)}</StatTile>
        <StatTile label="Serien gesehen">{formatNumber(stats.seriesWatched)}</StatTile>
        <StatTile label="Serien begonnen">{formatNumber(stats.seriesStarted)}</StatTile>
        <StatTile label="Episoden gesehen">{formatNumber(stats.episodesWatched)}</StatTile>
        <StatTile label="Sehzeit">
          {formatHours(stats.watchTimeHours)} <small className={styles.tileNote}>(geschätzt)</small>
        </StatTile>
      </dl>
      {stats.watchTimeIncomplete ? (
        <p className={styles.hint}>
          Die Sehzeit ist geschätzt; für einige Titel fehlen Laufzeitangaben.
        </p>
      ) : null}

      <div className={styles.panels}>
        <div className={`card ${styles.panel}`}>
          <h3 id="profil-genres" className={styles.panelTitle}>
            Top-Genres
          </h3>
          {stats.topGenres.length === 0 ? (
            <EmptyState>Noch keine Genres.</EmptyState>
          ) : (
            <ol className={styles.genres} aria-labelledby="profil-genres">
              {stats.topGenres.map((genre) => (
                <li key={genre.genre} className={styles.genre}>
                  {genre.genre} <span className="muted">({formatNumber(genre.count)})</span>
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className={`card ${styles.panel}`}>
          <h3 className={styles.panelTitle}>Aktivität (12 Wochen)</h3>
          <ActivityChart activity={stats.activity} />
        </div>
      </div>

      <div className={`card ${styles.panel}`}>
        <h3 id="profil-laufend" className={styles.panelTitle}>
          Aktuell laufende Serien
        </h3>
        {stats.currentlyWatching.length === 0 ? (
          <EmptyState>Keine laufenden Serien.</EmptyState>
        ) : (
          <ul className={styles.running} aria-labelledby="profil-laufend">
            {stats.currentlyWatching.map((entry) => (
              <li key={entry.titleId} className={styles.runningItem}>
                <Link
                  className={styles.runningName}
                  href={`/titles/${encodeURIComponent(entry.titleId)}`}
                >
                  {entry.name}
                </Link>
                <progress
                  className={styles.progress}
                  value={entry.watchedEpisodes}
                  max={Math.max(entry.totalEpisodes, entry.watchedEpisodes, 1)}
                  aria-label={`Fortschritt ${entry.name}`}
                />
                <span className={styles.runningCount}>
                  {entry.watchedEpisodes} / {entry.totalEpisodes} Episoden
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function topGenre(stats: UserStats): string {
  return stats.topGenres[0]?.genre ?? "–";
}

function Comparison({
  profile,
  stats,
  ownStats,
}: {
  profile: Profile;
  stats: UserStats;
  ownStats: UserStats;
}) {
  const rows: [string, string, string][] = [
    ["Filme", formatNumber(ownStats.moviesWatched), formatNumber(stats.moviesWatched)],
    ["Serien", formatNumber(ownStats.seriesWatched), formatNumber(stats.seriesWatched)],
    ["Episoden", formatNumber(ownStats.episodesWatched), formatNumber(stats.episodesWatched)],
    [
      "Sehzeit (geschätzt)",
      formatHours(ownStats.watchTimeHours),
      formatHours(stats.watchTimeHours),
    ],
    ["Top-Genre", topGenre(ownStats), topGenre(stats)],
  ];
  return (
    <section aria-labelledby="profil-vergleich" className={styles.section}>
      <h2 id="profil-vergleich" className={styles.sectionTitle}>
        Vergleich
      </h2>
      <div className={`card ${styles.tableCard}`}>
        <table className={`table ${styles.comparison}`}>
          <thead>
            <tr>
              <th scope="col">Kennzahl</th>
              <th scope="col" className={styles.own}>
                Du
              </th>
              <th scope="col" className={styles.other}>
                {profile.displayName}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, own, other]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td className={styles.own}>{own}</td>
                <td className={styles.other}>{other}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/**
 * Profilseite eines Users (eigene oder fremde): Kopf, Stats (falls freigegeben) und – für
 * eingeloggte Betrachter auf fremden Profilen – ein Vergleich mit den eigenen Stats.
 */
export function UserProfile({ username, viewerUsername }: UserProfileProps) {
  const [state, setState] = useState<LoadState>({ kind: "loading" });

  useEffect(() => {
    let active = true;
    void loadProfile(username, viewerUsername).then((loaded) => {
      if (active) {
        setState(loaded);
      }
    });
    return () => {
      active = false;
    };
  }, [username, viewerUsername]);

  if (state.kind === "loading") {
    return <p className={styles.loading}>Wird geladen …</p>;
  }
  if (state.kind === "not-found") {
    return <ProfileNotFound />;
  }
  if (state.kind === "error") {
    return (
      <div className={`card ${styles.errorCard}`}>
        <h1 className={styles.errorTitle}>Profil nicht verfügbar</h1>
        <p role="alert" className="error">
          Das Profil konnte gerade nicht geladen werden. Bitte versuche es später erneut.
        </p>
      </div>
    );
  }

  const { profile, stats, ownStats, watchlists, ratings, activity } = state;
  const nothingShared = !profile.isSelf && stats === null && watchlists === null;
  return (
    <div className={styles.profile}>
      <ProfileHeader profile={profile} loggedIn={viewerUsername !== null} />
      {profile.nowWatching || profile.favoriteSeries ? (
        <div className={styles.highlights}>
          {profile.nowWatching ? (
            <NowWatchingCard
              nowWatching={profile.nowWatching}
              isSelf={profile.isSelf}
              displayName={profile.displayName}
            />
          ) : null}
          {profile.favoriteSeries ? (
            <FavoriteSeriesCard
              favorite={profile.favoriteSeries}
              isSelf={profile.isSelf}
              displayName={profile.displayName}
            />
          ) : null}
        </div>
      ) : null}
      {profile.isSelf && (!profile.nowWatching || !profile.favoriteSeries) ? (
        <p className={styles.empty}>
          {!profile.nowWatching && !profile.favoriteSeries
            ? "Zeig deinen Freunden, was du gerade schaust und welche Serie du am meisten liebst: "
            : !profile.nowWatching
              ? "Zeig deinen Freunden, was du gerade schaust: "
              : "Zeig deinen Freunden deine Lieblingsserie: "}
          {!profile.nowWatching ? (
            <Link href="/profil#schaue-ich-gerade">Serie festlegen</Link>
          ) : null}
          {!profile.nowWatching && !profile.favoriteSeries ? " · " : null}
          {!profile.favoriteSeries ? (
            <Link href="/profil#lieblingsserie">Lieblingsserie wählen</Link>
          ) : null}
        </p>
      ) : null}
      {activity ? (
        <UserActivity items={activity} isSelf={profile.isSelf} name={profile.displayName} />
      ) : null}
      {stats === "error" ? (
        <p role="alert" className={`error ${styles.alert}`}>
          Die Statistiken konnten nicht geladen werden.
        </p>
      ) : stats ? (
        <>
          <StatsSection stats={stats} />
          {ownStats && viewerUsername !== null && !profile.isSelf ? (
            <Comparison profile={profile} stats={stats} ownStats={ownStats} />
          ) : null}
        </>
      ) : null}
      {ratings ? (
        <RatingsSection ratings={ratings} isSelf={profile.isSelf} name={profile.displayName} />
      ) : null}
      {profile.isSelf ? (
        <section aria-labelledby="profil-watchlists" className={styles.section}>
          <h2 id="profil-watchlists" className={styles.sectionTitle}>
            Watchlists
          </h2>
          <p>
            <Link className="btn btn-primary" href="/watchlists">
              Meine Watchlists verwalten
            </Link>
          </p>
        </section>
      ) : watchlists !== null ? (
        <WatchlistsSection username={profile.username} watchlists={watchlists} />
      ) : null}
      {nothingShared ? (
        <EmptyState>
          {profile.displayName} hat keine Statistiken und keine Watchlists für dich freigegeben.
        </EmptyState>
      ) : null}
    </div>
  );
}

function RatingsSection({
  ratings,
  isSelf,
  name,
}: {
  ratings: UserRatings;
  isSelf: boolean;
  name: string;
}) {
  if (ratings.total === 0) {
    // Fremde Profile ohne Bewertungen zeigen nichts; im eigenen Profil ein Hinweis.
    return isSelf ? (
      <section aria-labelledby="profil-bewertungen" className={styles.section}>
        <h2 id="profil-bewertungen" className={styles.sectionTitle}>
          Bewertungen
        </h2>
        <EmptyState>
          Noch keine Bewertungen. Bewerte Gesehenes in deinen{" "}
          <Link href="/watchlists">Watchlists</Link> oder auf der Seite eines Titels.
        </EmptyState>
      </section>
    ) : null;
  }
  const items: PosterGridItem[] = ratings.ratings.map((entry) => ({
    id: entry.title.id,
    href: `/titles/${encodeURIComponent(entry.title.id)}`,
    title: entry.title.name,
    posterUrl: tmdbImageUrl(entry.title.posterPath, "w342"),
    subtitle: releaseYear(entry.title.releaseDate) ?? undefined,
    footer: <ScoreBadge score={entry.score} size="md" />,
  }));
  return (
    <section aria-labelledby="profil-bewertungen" className={styles.section}>
      <h2 id="profil-bewertungen" className={styles.sectionTitle}>
        Bewertungen
      </h2>
      <p className={styles.ratingSummary}>
        {ratings.total === 1 ? "1 Bewertung" : `${formatNumber(ratings.total)} Bewertungen`}
        {ratings.average !== null ? (
          <>
            {" · im Schnitt "}
            <strong>{formatAverage(ratings.average)}</strong>
            {" von 10"}
          </>
        ) : null}
      </p>
      <PosterGrid
        layout="row"
        ariaLabel={isSelf ? "Deine Bewertungen" : `Bewertungen von ${name}`}
        items={items}
      />
    </section>
  );
}

function WatchlistsSection({
  username,
  watchlists,
}: {
  username: string;
  watchlists: SharedWatchlist[] | "error";
}) {
  return (
    <section aria-labelledby="profil-watchlists" className={styles.section}>
      <h2 id="profil-watchlists" className={styles.sectionTitle}>
        Watchlists
      </h2>
      {watchlists === "error" ? (
        <p role="alert" className={`error ${styles.alert}`}>
          Die Watchlists konnten nicht geladen werden.
        </p>
      ) : watchlists.length === 0 ? (
        <EmptyState>Keine Watchlists.</EmptyState>
      ) : (
        <ul className={styles.listCards} aria-labelledby="profil-watchlists">
          {watchlists.map((list) => (
            <li key={list.id} className={`card ${styles.listCard}`}>
              <PosterPreview list={list} />
              <Link className={styles.listName} href={sharedWatchlistHref(username, list.id)}>
                {list.name}
              </Link>
              <span className={styles.listCount}>
                {list.itemCount === 1 ? "1 Eintrag" : `${formatNumber(list.itemCount)} Einträge`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
