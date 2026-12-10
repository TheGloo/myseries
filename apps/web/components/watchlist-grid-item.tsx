import type { ReactNode } from "react";

import { releaseYear, tmdbImageUrl } from "@/lib/format";
import { titleHref, type WatchlistItem } from "@/lib/watchlists";

import { EpisodeProgress } from "./EpisodeProgress";
import { StarRating, Stars } from "./StarRating";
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

/** Bewerten in der eigenen Liste: Sterne ändern (`null` entfernt die Bewertung). */
export interface GridItemRating {
  onChange: (stars: number | null) => void;
  busy: boolean;
}

/**
 * Sterne unter dem Poster: in der eigenen Liste (mit `rating`) zum Bewerten bei «Gesehen» oder
 * bestehender Bewertung, in fremden Listen nur die vergebene Bewertung.
 */
function starsOf(item: WatchlistItem, rating?: GridItemRating): ReactNode {
  const stars = item.stars ?? null;
  if (rating && (item.status === "WATCHED" || stars !== null)) {
    return (
      <StarRating
        value={stars}
        onChange={rating.onChange}
        busy={rating.busy}
        label={`Bewertung für ${item.title.name}`}
        size="sm"
      />
    );
  }
  return !rating && stars !== null ? <Stars stars={stars} /> : null;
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
  const stars = starsOf(item, rating);
  const footer =
    progress || stars ? (
      <>
        {progress ? (
          <EpisodeProgress
            watched={progress.watched}
            total={progress.total}
            name={item.title.name}
          />
        ) : null}
        {stars}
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
