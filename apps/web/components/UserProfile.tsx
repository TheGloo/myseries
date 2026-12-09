"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { isHttpsUrl } from "@/lib/auth";
import { formatDate } from "@/lib/format";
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

import { ProfileNotFound } from "./ProfileNotFound";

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
  const [statsResult, ownResult, listsResult] = await Promise.all([
    canStats ? fetchUserStats(profile.username) : Promise.resolve(null),
    compare ? fetchUserStats(viewerUsername) : Promise.resolve(null),
    loadLists ? fetchUserWatchlists(profile.username) : Promise.resolve(null),
  ]);
  return {
    kind: "loaded",
    profile,
    stats: statsResult === null ? null : statsResult.ok ? statsResult.data : "error",
    ownStats: ownResult?.ok ? ownResult.data : null,
    watchlists: listsResult === null ? null : listsResult.ok ? listsResult.data : "error",
  };
}

function Avatar({ profile }: { profile: Profile }) {
  const url = profile.avatarUrl?.trim() ?? "";
  if (!url || !isHttpsUrl(url)) {
    return (
      <div className="profile-avatar profile-avatar-placeholder" aria-hidden="true">
        {profile.displayName.slice(0, 1).toUpperCase()}
      </div>
    );
  }
  return (
    // Externe Bild-URL des Benutzers: bewusst kein next/image (keine Domain-Freigabe nötig).
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className="profile-avatar"
      src={url}
      alt={`Avatar von ${profile.displayName}`}
      width={96}
      height={96}
      referrerPolicy="no-referrer"
    />
  );
}

function ProfileHeader({ profile, loggedIn }: { profile: Profile; loggedIn: boolean }) {
  const memberSince = formatDate(profile.memberSince);
  return (
    <header className="profile-header">
      <Avatar profile={profile} />
      <div>
        <h1>{profile.displayName}</h1>
        <p className="profile-username">@{profile.username}</p>
        {memberSince ? <p>Mitglied seit {memberSince}</p> : null}
        {profile.isSelf ? (
          <p className="profile-relation">
            Das ist dein Profil. <Link href="/profil">Profil bearbeiten</Link>
          </p>
        ) : loggedIn ? (
          <p className="profile-relation">{relationLabel(profile.relation)}</p>
        ) : null}
      </div>
    </header>
  );
}

function weekLabel(week: ActivityWeek): string {
  const match = /-W(\d{2})$/.exec(week.week);
  return match ? `KW ${Number(match[1])}` : week.week;
}

function ActivityChart({ activity }: { activity: ActivityWeek[] }) {
  const max = Math.max(0, ...activity.map((week) => week.episodes + week.movies));
  if (activity.length === 0) {
    return <p>Keine Aktivität.</p>;
  }
  return (
    <ol className="activity-chart" aria-label="Aktivität der letzten 12 Wochen">
      {activity.map((week) => {
        const total = week.episodes + week.movies;
        const height = max > 0 ? Math.round((total / max) * 100) : 0;
        const label = `${weekLabel(week)}: ${week.episodes} Episoden, ${week.movies} Filme`;
        return (
          <li key={week.week} className="activity-week" title={label} aria-label={label}>
            <span className="activity-bar" style={{ height: `${height}%` }} />
            <span className="activity-label" aria-hidden="true">
              {weekLabel(week).replace("KW ", "")}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function StatsSection({ stats }: { stats: UserStats }) {
  return (
    <section aria-labelledby="profil-stats" className="profile-stats">
      <h2 id="profil-stats">Statistiken</h2>
      <dl className="stats-figures">
        <div>
          <dt>Filme gesehen</dt>
          <dd>{formatNumber(stats.moviesWatched)}</dd>
        </div>
        <div>
          <dt>Serien gesehen</dt>
          <dd>{formatNumber(stats.seriesWatched)}</dd>
        </div>
        <div>
          <dt>Serien begonnen</dt>
          <dd>{formatNumber(stats.seriesStarted)}</dd>
        </div>
        <div>
          <dt>Episoden gesehen</dt>
          <dd>{formatNumber(stats.episodesWatched)}</dd>
        </div>
        <div>
          <dt>Sehzeit</dt>
          <dd>
            {formatHours(stats.watchTimeHours)} <small>(geschätzt)</small>
          </dd>
        </div>
      </dl>
      {stats.watchTimeIncomplete ? (
        <p className="profile-hint">
          Die Sehzeit ist geschätzt; für einige Titel fehlen Laufzeitangaben.
        </p>
      ) : null}

      <h3 id="profil-genres">Top-Genres</h3>
      {stats.topGenres.length === 0 ? (
        <p>Noch keine Genres.</p>
      ) : (
        <ol className="top-genres" aria-labelledby="profil-genres">
          {stats.topGenres.map((genre) => (
            <li key={genre.genre}>
              {genre.genre} <span className="muted">({formatNumber(genre.count)})</span>
            </li>
          ))}
        </ol>
      )}

      <h3>Aktivität (12 Wochen)</h3>
      <ActivityChart activity={stats.activity} />

      <h3 id="profil-laufend">Aktuell laufende Serien</h3>
      {stats.currentlyWatching.length === 0 ? (
        <p>Keine laufenden Serien.</p>
      ) : (
        <ul className="currently-watching" aria-labelledby="profil-laufend">
          {stats.currentlyWatching.map((entry) => (
            <li key={entry.titleId}>
              <Link href={`/titles/${encodeURIComponent(entry.titleId)}`}>{entry.name}</Link>
              <progress
                value={entry.watchedEpisodes}
                max={Math.max(entry.totalEpisodes, entry.watchedEpisodes, 1)}
                aria-label={`Fortschritt ${entry.name}`}
              />
              <span className="muted">
                {entry.watchedEpisodes} / {entry.totalEpisodes} Episoden
              </span>
            </li>
          ))}
        </ul>
      )}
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
    <section aria-labelledby="profil-vergleich">
      <h2 id="profil-vergleich">Vergleich</h2>
      <table className="stats-comparison">
        <thead>
          <tr>
            <th scope="col">Kennzahl</th>
            <th scope="col">Du</th>
            <th scope="col">{profile.displayName}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, own, other]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td>{own}</td>
              <td>{other}</td>
            </tr>
          ))}
        </tbody>
      </table>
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
    return <p>Wird geladen …</p>;
  }
  if (state.kind === "not-found") {
    return <ProfileNotFound />;
  }
  if (state.kind === "error") {
    return (
      <>
        <h1>Profil nicht verfügbar</h1>
        <p role="alert" className="error">
          Das Profil konnte gerade nicht geladen werden. Bitte versuche es später erneut.
        </p>
      </>
    );
  }

  const { profile, stats, ownStats, watchlists } = state;
  return (
    <>
      <ProfileHeader profile={profile} loggedIn={viewerUsername !== null} />
      {stats === "error" ? (
        <p role="alert" className="error">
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
      {profile.isSelf ? (
        <section aria-labelledby="profil-watchlists" className="profile-watchlists">
          <h2 id="profil-watchlists">Watchlists</h2>
          <p>
            <Link href="/watchlists">Meine Watchlists verwalten</Link>
          </p>
        </section>
      ) : watchlists !== null ? (
        <WatchlistsSection username={profile.username} watchlists={watchlists} />
      ) : null}
    </>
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
    <section aria-labelledby="profil-watchlists" className="profile-watchlists">
      <h2 id="profil-watchlists">Watchlists</h2>
      {watchlists === "error" ? (
        <p role="alert" className="error">
          Die Watchlists konnten nicht geladen werden.
        </p>
      ) : watchlists.length === 0 ? (
        <p>Keine Watchlists.</p>
      ) : (
        <ul className="watchlist-list" aria-labelledby="profil-watchlists">
          {watchlists.map((list) => (
            <li key={list.id} className="watchlist-row">
              <Link className="watchlist-name" href={sharedWatchlistHref(username, list.id)}>
                {list.name}
              </Link>
              <span className="watchlist-count">
                {list.itemCount === 1 ? "1 Eintrag" : `${formatNumber(list.itemCount)} Einträge`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
