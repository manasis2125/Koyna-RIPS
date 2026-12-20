import { SignOut } from "@/components/admin/AuthButtons";
import { Card } from "@/components/ui/Card";
import Link from "next/link";

export default function NoAccessPage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-4 px-4">
      <Card title="No access">
        <p className="text-sm">
          You are signed in, but this Google account is not on the admin list. Ask an admin to invite it, or sign out and use another account.
        </p>
        <div className="mt-4"><SignOut /></div>
      </Card>
      <Link href="/" className="text-center text-sm text-muted-foreground hover:text-foreground">Back to the public site</Link>
    </main>
  );
}
