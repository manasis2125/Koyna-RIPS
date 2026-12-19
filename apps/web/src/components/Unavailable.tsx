import { EmptyState } from "@/components/ui/EmptyState";

/** A failed API call: say so plainly, show the short error, render no numbers. */
export function Unavailable({ error }: { error: string }) {
  return (
    <EmptyState title="Data unavailable">
      <p role="status">{error}. Nothing cached is shown in its place.</p>
    </EmptyState>
  );
}
