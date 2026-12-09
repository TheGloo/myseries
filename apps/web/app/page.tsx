import Link from "next/link";

export default function HomePage() {
  return (
    <main>
      <h1>MySeries</h1>
      <p>
        Erstelle Watchlists für Filme und Serien, erhalte Alerts, sobald neuer Content erscheint,
        und schau dir die Profile deiner Freunde an.
      </p>
      <p>
        <Link href="/search">Filme und Serien suchen</Link>
      </p>
    </main>
  );
}
