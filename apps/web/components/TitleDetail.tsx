import Image from "next/image";

import type { Title } from "@/lib/api";
import { formatDate, formatRuntime, formatStatus, tmdbImageUrl, typeLabel } from "@/lib/format";

import { Poster } from "./Poster";
import { SeasonList } from "./SeasonList";

/**
 * Detailansicht für Filme und Serien; bei Serien zusätzlich die Staffeln mit Episoden und
 * (eingeloggt) dem Episodenfortschritt.
 */
export function TitleDetail({ title, loggedIn = false }: { title: Title; loggedIn?: boolean }) {
  const backdrop = tmdbImageUrl(title.backdropPath, "w1280");
  const facts: { label: string; value: string | null }[] = [
    { label: "Genres", value: title.genres.length > 0 ? title.genres.join(", ") : null },
    {
      label: title.type === "movie" ? "Erscheinungsdatum" : "Erstausstrahlung",
      value: formatDate(title.releaseDate),
    },
    { label: "Laufzeit", value: formatRuntime(title.runtime) },
    { label: "Status", value: formatStatus(title.status) },
  ];

  return (
    <article className="title-detail">
      {backdrop ? (
        <div className="backdrop">
          <Image src={backdrop} alt="" fill priority sizes="100vw" className="backdrop-image" />
        </div>
      ) : null}
      <div className="title-head">
        <Poster path={title.posterPath} name={title.name} width={300} priority />
        <div>
          <h1>
            {title.name}{" "}
            <span className={`badge badge-${title.type}`}>{typeLabel(title.type)}</span>
          </h1>
          {title.originalName && title.originalName !== title.name ? (
            <p className="original-name">Originaltitel: {title.originalName}</p>
          ) : null}
          <dl className="facts">
            {facts.map((fact) => (
              <div key={fact.label}>
                <dt>{fact.label}</dt>
                <dd>{fact.value ?? "–"}</dd>
              </div>
            ))}
          </dl>
          <h2>Handlung</h2>
          <p>{title.overview || "Keine Beschreibung vorhanden."}</p>
        </div>
      </div>
      {title.type === "tv" ? (
        <SeasonList
          titlePublicId={title.publicId}
          seasons={title.seasons ?? []}
          loggedIn={loggedIn}
        />
      ) : null}
    </article>
  );
}
