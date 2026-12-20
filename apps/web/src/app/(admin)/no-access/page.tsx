import { SignOut } from "@/components/admin/AuthButtons";
import { Card } from "@/components/ui/Card";
import { SITE } from "@/lib/site";
import Link from "next/link";

export default function NoAccessPage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-4 px-4">
      <Card title="No access">
        <p className="text-sm">
          You are signed in, but this account cannot open that page. Either it is not on the list, so ask an admin to add it, or your role only reads the system.
        </p>
        <div className="mt-4 flex items-center gap-4"><SignOut /><Link href="/admin" className="text-sm text-primary hover:underline">Open the admin area</Link></div>
      </Card>
      <a href={SITE.url} className="text-center text-sm text-muted-foreground hover:text-foreground">Back to the public site</a>
    </main>
  );
}
