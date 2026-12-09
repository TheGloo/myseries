import Link from "next/link";

export function SiteHeader() {
  return (
    <header className="site-header">
      <nav aria-label="Hauptnavigation">
        <Link href="/" className="site-brand">
          MySeries
        </Link>
        <Link href="/search">Suche</Link>
      </nav>
    </header>
  );
}
