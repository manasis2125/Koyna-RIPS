import { AdminNav } from "@/components/admin/AdminNav";
import { SignOut } from "@/components/admin/AuthButtons";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { adminGet } from "@/lib/admin/api";
import { SITE } from "@/lib/site";
import Link from "next/link";

/** Shell only. Next keeps a layout between page changes, so each page runs its own access check as well. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = await adminGet<{ email: string }>("/me");
  return (
    <>
      <header className="border-b bg-card">
        <div className="mx-auto max-w-7xl px-4">
          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            <Link href="/" className="font-semibold">{SITE.name} <span className="font-normal text-muted-foreground">admin</span></Link>
            <div className="flex items-center gap-3">
              {me.state === "ok" ? <span className="hidden text-sm text-muted-foreground sm:inline">{me.data.email}</span> : null}
              <ThemeToggle />
              <SignOut />
            </div>
          </div>
          <AdminNav />
        </div>
      </header>
      <main className="mx-auto max-w-7xl space-y-5 px-4 py-6">{children}</main>
    </>
  );
}
