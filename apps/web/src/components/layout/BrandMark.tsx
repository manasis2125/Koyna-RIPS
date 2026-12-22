// no-literals: logo drawing
/** One-colour logo mark (docs/assets/brand/mark.svg): water, dam wall and the rising line, in the text colour. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden className={className}>
      <path d="M3 19H17.5V29H3Z" fill="currentColor" opacity=".55" />
      <path d="M19 6H23L29 29H19Z" fill="currentColor" />
      <path d="M5 15L15 10" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}
