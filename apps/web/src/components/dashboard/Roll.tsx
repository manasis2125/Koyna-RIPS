// no-literals: digit positions
import type { CSSProperties } from "react";

/** A number whose digits roll to their new place, like a water meter. Screen readers and search engines get plain text. */
export function Roll({ text }: { text: string }) {
  return (
    <span className="roll">
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {[...text].map((c, i) => (/\d/.test(c)
          ? <span key={i - text.length} className="roll-d"><i style={{ "--d": Number(c) } as CSSProperties} /></span>
          : <span key={`c${i - text.length}`} className="roll-c" data-c={c} />))}
      </span>
    </span>
  );
}
