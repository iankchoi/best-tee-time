/**
 * Decorative schematic art for the course page's left column, ported
 * from the inline SVGs in docs/mockups/tee-flow.html. There is no real
 * aerial-imagery or map-tile data source in this plan, so these are
 * explicitly labelled as schematics rather than dressed up to look like
 * real imagery they aren't.
 */
export function AerialSchematic() {
  return (
    <svg
      viewBox="0 0 400 180"
      role="img"
      aria-label="Schematic aerial view of the course layout, not a real satellite image"
    >
      <rect width="400" height="180" fill="var(--brand-wash)" />
      <path
        d="M24 160 C70 120 70 70 110 44 L150 54 C118 82 112 126 70 168Z"
        fill="var(--brand)"
        opacity=".34"
      />
      <path
        d="M176 168 C196 120 236 96 300 84 L316 118 C258 128 228 148 214 172Z"
        fill="var(--brand)"
        opacity=".34"
      />
      <ellipse cx="120" cy="48" rx="13" ry="9" fill="var(--brand)" opacity=".72" />
      <ellipse cx="306" cy="92" rx="13" ry="9" fill="var(--brand)" opacity=".72" />
    </svg>
  );
}

export function LocationSchematic({ town }: { town: string }) {
  return (
    <svg
      viewBox="0 0 400 180"
      role="img"
      aria-label={`Schematic map showing the course's position within ${town}, not a real map tile`}
    >
      <rect width="400" height="180" fill="var(--locked)" />
      <path
        d="M0 142 L150 115 L250 130 L400 101"
        stroke="var(--line-2)"
        strokeWidth="10"
        fill="none"
      />
      <circle cx="196" cy="84" r="34" fill="var(--red)" opacity=".14" />
      <circle cx="196" cy="84" r="8" fill="var(--red)" />
    </svg>
  );
}
