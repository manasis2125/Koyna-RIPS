import { GoogleSignIn } from "@/components/admin/AuthButtons";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { authConfig } from "@/lib/auth/config";
import { SITE } from "@/lib/site";
import Link from "next/link";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  const { error } = await searchParams;
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-sm flex-col justify-center gap-4 px-4">
      <Card title={`${SITE.name} admin`} subtitle="For invited people, and read only for CWC and Maharashtra WRD officials with a government address.">
        {authConfig() ? <GoogleSignIn /> : <Banner variant="warn" title="Sign-in is not set up">The server has no sign-in settings yet.</Banner>}
        {error ? <p role="alert" className="mt-3 text-sm text-destructive">Google sign-in did not finish. Try again.</p> : null}
      </Card>
      <Link href="/" className="text-center text-sm text-muted-foreground hover:text-foreground">Back to the public site</Link>
    </main>
  );
}
