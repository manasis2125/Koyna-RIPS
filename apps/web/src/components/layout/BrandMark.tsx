// no-literals: logo drawing
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={className}>
      <path d="M3 20V5h3.5L11 20H3Z" fill="currentColor" />
      <path d="M11.5 10h9.5M11.5 14h9.5M11.5 18h9.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
