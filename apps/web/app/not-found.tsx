import Link from "next/link";

export default function NotFound() {
  return (
    <main>
      <h1>Seite nicht gefunden</h1>
      <p>Die gesuchte Seite, der Film oder die Serie existiert nicht.</p>
      <p>
        <Link href="/search">Zur Suche</Link>
      </p>
    </main>
  );
}
