import type { ReactNode } from "react";

import { releaseYear, tmdbImageUrl } from "@/lib/format";
import { titleHref, type WatchlistItem } from "@/lib/watchlists";

import { EpisodeProgress } from "./EpisodeProgress";
import { ScoreBadge, ScoreSelect } from "./Rating";
import type { PosterGridItem } from "./PosterGrid";
import { WatchlistStatusBadge } from "./WatchlistStatusBadge";

/**
 * Episodenfortschritt eines Eintrags, falls die API ihn mitliefert. Die Watchlist-Routen liefern
 * ihn derzeit nicht; ohne Daten (oder bei Filmen) wird kein Balken angezeigt.
 */
interface ItemProgress {
  watchedEpisodes?: unknown;
  totalEpisodes?: unknown;
}

function progressOf(item: WatchlistItem): { watched: number; total: number } | null {
  if (item.title.type !== "tv") {
    return null;
  }
  const progress = (item as WatchlistItem & { progress?: ItemProgress | null }).progress;
  const watched = progress?.watchedEpisodes;
  const total = progress?.totalEpisodes;
  if (typeof watched !== "number" || typeof total !== "number") {
    return null;
  }
  return { watched, total };
}

/** Bewerten in der eigenen Liste: Punkte ändern (`null` entfernt die Bewertung). */
export interface GridItemRating {
  onChange: (score: number | null) => void;
  busy: boolean;
}

/**
 * Bewertung unter dem Poster: in der eigenen Liste (mit `rating`) eine Auswahl 1–10 bei «Gesehen»
 * oder bestehender Bewertung, in fremden Listen nur die vergebene Bewertung.
 */
function scoreOf(item: WatchlistItem, rating?: GridItemRating): ReactNode {
  const score = item.score ?? null;
  if (rating && (item.status === "WATCHED" || score !== null)) {
    return (
      <ScoreSelect
        value={score}
        onChange={rating.onChange}
        busy={rating.busy}
        label={`Bewertung für ${item.title.name}`}
      />
    );
  }
  return !rating && score !== null ? <ScoreBadge score={score} size="md" /> : null;
}

/**
 * Eintrag einer Watchlist als PosterGrid-Element: Poster, Titel, Jahr, Status-Badge, Fortschritt,
 * Bewertung. `actions` (z. B. das Drei-Punkte-Menü) erscheint oben rechts auf dem Poster.
 */
export function watchlistGridItem(
  item: WatchlistItem,
  actions?: ReactNode,
  rating?: GridItemRating,
): PosterGridItem {
  const progress = progressOf(item);
  const score = scoreOf(item, rating);
  const footer =
    progress || score ? (
      <>
        {progress ? (
          <EpisodeProgress
            watched={progress.watched}
            total={progress.total}
            name={item.title.name}
          />
        ) : null}
        {score}
      </>
    ) : undefined;

  return {
    id: item.id,
    href: titleHref(item.title),
    title: item.title.name,
    posterUrl: tmdbImageUrl(item.title.posterPath, "w342"),
    subtitle: releaseYear(item.title.releaseDate) ?? undefined,
    badge: <WatchlistStatusBadge status={item.status} />,
    actions,
    footer,
  };
}
