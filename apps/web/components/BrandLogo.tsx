/**
 * Logo-Marke von MySeries: ein Fernseher mit Antenne und einem Haken auf dem Bildschirm (gesehen,
 * abgehakt). Die Farben kommen aus dem aktiven Thema (`--color-primary` für das Gehäuse,
 * `--color-accent` für Antenne und Haken), damit die Marke zu allen Themen passt. Favicon und
 * App-Icons (`app/icon.svg`, `app/apple-icon.png`, `public/icons/`) zeigen dieselbe Form in den
 * Farben des Standardthemas «bordeaux».
 */
export function BrandLogo({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M8 2.5l4 4 4-4" stroke="var(--color-accent)" strokeWidth="2" />
      <rect
        x="2"
        y="6.5"
        width="20"
        height="15"
        rx="4.5"
        stroke="var(--color-primary)"
        strokeWidth="2.6"
      />
      <path d="M7.6 14.2l3 3 5.8-5.9" stroke="var(--color-accent)" strokeWidth="2.6" />
    </svg>
  );
}
