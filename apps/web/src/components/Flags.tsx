import { explainFlag, FLAGS_HEADING, FLAGS_KEPT_NOTE, type FlagTone } from "@/lib/flags";

const TONE: Record<FlagTone, string> = { caution: "text-destructive", info: "text-muted-foreground" };

/** A flag token with its explanation on hover (title) and to screen readers; the text itself is shown nearby. */
export function FlagToken({ flag }: { flag: string }) {
  const e = explainFlag(flag);
  return (
    <abbr title={e.text} data-flag={flag} className={`no-underline ${TONE[e.tone]}`}>
      {flag}
    </abbr>
  );
}

/** One flag with its plain-language explanation written out (value card). */
export function FlagLine({ flag }: { flag: string }) {
  const e = explainFlag(flag);
  return (
    <p data-flag={flag} className={`text-xs ${TONE[e.tone]}`}>
      <span className="font-medium">flag: {flag}</span>
      {e.known ? <span> — {e.text}</span> : null}
    </p>
  );
}

/** "Flags explained": only the flags present, plus the note that flagged days are kept, not hidden. */
export function FlagGlossary({ flags }: { flags: string[] }) {
  return (
    <div className="flex flex-col gap-1 text-xs">
      {flags.length > 0 ? (
        <>
          <h3 className="font-semibold text-foreground">{FLAGS_HEADING}</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            {flags.map((f) => {
              const e = explainFlag(f);
              return (
                <div key={f} className="contents" data-flag={f}>
                  <dt className={`font-medium ${TONE[e.tone]}`}>{f}</dt>
                  <dd className="text-foreground">{e.text}</dd>
                </div>
              );
            })}
          </dl>
        </>
      ) : null}
      <p className="text-muted-foreground">{FLAGS_KEPT_NOTE}</p>
    </div>
  );
}
