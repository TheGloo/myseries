/**
 * Logo-Marke von MySeries: ein Fortschrittsring aus vier Abschnitten (drei gesehen, einer offen)
 * um ein «M». Die Farben kommen aus dem aktiven Thema (`--color-primary`, `--color-accent`,
 * `--color-border-strong`), damit die Marke zu allen Themen passt. Favicon und App-Icons
 * (`app/icon.svg`, `app/apple-icon.png`, `public/icons/`) zeigen dieselbe Form in den Farben des
 * Standardthemas «bordeaux».
 */
export function BrandLogo({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <g fill="none" strokeWidth="3.2" transform="rotate(-84 12 12)">
        <circle
          cx="12"
          cy="12"
          r="9.4"
          stroke="var(--color-border-strong)"
          opacity="0.5"
          strokeDasharray="12.2 2.56"
        />
        <circle
          cx="12"
          cy="12"
          r="9.4"
          stroke="var(--color-primary)"
          strokeDasharray="12.2 2.56 12.2 2.56 12.2 100"
        />
      </g>
      <path
        d="M7.6 15.5V8.7l4.4 4.6 4.4-4.6v6.8"
        fill="none"
        stroke="var(--color-accent)"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
