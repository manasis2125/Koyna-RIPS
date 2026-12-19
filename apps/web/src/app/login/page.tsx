import { BrandMark } from "@/components/layout/SiteHeader";
import { Banner } from "@/components/ui/Banner";
import { SITE } from "@/lib/site";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false, follow: false },
};

export default function LoginPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-2.5 text-foreground">
            <span className="inline-flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <BrandMark className="size-4" />
            </span>
            <span className="text-sm font-semibold tracking-tight">{SITE.name}</span>
          </Link>
          <Link href="/" className="text-xs text-muted-foreground hover:text-foreground">
            Back to public site
          </Link>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-[400px]">
          <p className="text-[11px] tracking-[0.1em] text-ink-3 uppercase">Official access</p>
          <h1 className="mt-1 text-[1.9rem]">Sign in</h1>
          <p className="mt-2 text-[13px] leading-6 text-ink-2">
            Accounts are for invited officials and administrators. There is no public sign-up.
          </p>

          <Banner variant="info" className="mt-5" title="Sign-in is not enabled yet">
            Authentication (Neon Auth) is not wired. The form is disabled on purpose: a working-looking login that
            accepts anything would be worse than none.
          </Banner>

          <form className="mt-6 space-y-4" aria-describedby="login-note">
            <div>
              <label htmlFor="email" className="mb-1 block text-[12px] font-medium text-ink-2">
                Email
              </label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                disabled
                className="h-10 w-full border border-line bg-surface-2 px-3 text-[13px] text-ink-3 disabled:cursor-not-allowed"
                placeholder="name@organisation.in"
              />
            </div>
            <div>
              <label htmlFor="password" className="mb-1 block text-[12px] font-medium text-ink-2">
                Password
              </label>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                disabled
                className="h-10 w-full border border-line bg-surface-2 px-3 text-[13px] text-ink-3 disabled:cursor-not-allowed"
                placeholder="••••••••"
              />
            </div>
            <button
              type="submit"
              disabled
              className="h-10 w-full bg-brand font-mono text-[12px] font-medium tracking-wide text-bg uppercase opacity-50 disabled:cursor-not-allowed"
            >
              Sign in
            </button>
            <p id="login-note" className="text-[11.5px] leading-5 text-ink-3">
              Sessions will be checked server-side on every request. Hiding a link is never the security boundary.
            </p>
          </form>
        </div>
      </main>
    </div>
  );
}
