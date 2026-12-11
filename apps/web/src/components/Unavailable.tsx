/** A failed API call: say so plainly, show the short error, render no numbers. */
export function Unavailable({ error }: { error: string }) {
  return (
    <div role="status" className="rounded-sm border border-rule bg-wash px-4 py-3 text-sm">
      <strong className="font-semibold">Data unavailable</strong>
      <span className="text-muted"> — {error}</span>
    </div>
  );
}
