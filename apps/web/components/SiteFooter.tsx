import Image from "next/image";

export const TMDB_ATTRIBUTION =
  "This product uses the TMDB API but is not endorsed or certified by TMDB.";

/** Footer mit der von TMDB verlangten Attribution (Logo und Hinweis). */
export function SiteFooter() {
  return (
    <footer className="site-footer">
      <a
        href="https://www.themoviedb.org/"
        target="_blank"
        rel="noopener noreferrer"
        className="tmdb-attribution"
      >
        <Image src="/tmdb-logo.svg" alt="The Movie Database (TMDB)" width={60} height={43} />
      </a>
      <p>
        {TMDB_ATTRIBUTION}{" "}
        <a href="https://www.themoviedb.org/" target="_blank" rel="noopener noreferrer">
          themoviedb.org
        </a>
      </p>
    </footer>
  );
}
