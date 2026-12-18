/** App mark: a minimal barbell on a rounded square. Mirrors public/icons/icon.svg. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 512 512" className={className} aria-hidden>
      <rect width="512" height="512" rx="112" fill="var(--fg)" />
      <g fill="var(--bg)">
        <rect x="96" y="176" width="44" height="160" rx="14" />
        <rect x="372" y="176" width="44" height="160" rx="14" />
        <rect x="148" y="208" width="34" height="96" rx="11" />
        <rect x="330" y="208" width="34" height="96" rx="11" />
        <rect x="182" y="242" width="148" height="28" rx="8" />
      </g>
    </svg>
  );
}
