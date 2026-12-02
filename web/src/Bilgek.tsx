/** Білгек — robot snow-leopard mascot (placeholder art, final design later). */
export function Bilgek({ size = 72 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Білгек">
      <path d="M14 18 L20 6 L26 16 Z M50 18 L44 6 L38 16 Z" fill="var(--brand)" />
      <rect x="10" y="14" width="44" height="38" rx="12" fill="var(--brand)" />
      <rect x="16" y="22" width="32" height="18" rx="7" fill="var(--surface)" />
      <circle cx="25" cy="31" r="3.5" fill="var(--text)" />
      <circle cx="39" cy="31" r="3.5" fill="var(--text)" />
      <path d="M29 36 Q32 39 35 36" stroke="var(--text)" strokeWidth="2" fill="none" strokeLinecap="round" />
      <circle cx="18" cy="46" r="2.2" fill="var(--accent)" />
      <circle cx="32" cy="47" r="2.2" fill="var(--accent)" />
      <circle cx="46" cy="46" r="2.2" fill="var(--accent)" />
      <line x1="32" y1="14" x2="32" y2="7" stroke="var(--accent)" strokeWidth="2.5" />
      <circle cx="32" cy="6" r="2.5" fill="var(--accent)" />
    </svg>
  )
}
