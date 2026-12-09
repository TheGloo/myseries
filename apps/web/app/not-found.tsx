import Link from "next/link";

import { AuthCard } from "@/components/AuthCard";

export default function NotFound() {
  return (
    <AuthCard
      title="Seite nicht gefunden"
      footer={{ text: "Du suchst etwas Bestimmtes?", href: "/search", label: "Zur Suche" }}
    >
      <p className="muted">Die gesuchte Seite, der Film oder die Serie existiert nicht.</p>
      <p>
        <Link href="/" className="btn btn-primary">
          Zur Startseite
        </Link>
      </p>
    </AuthCard>
  );
}
