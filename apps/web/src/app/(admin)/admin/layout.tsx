import { AdminNav } from "@/components/admin/AdminNav";
import { SignOut } from "@/components/admin/AuthButtons";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { adminGet } from "@/lib/admin/api";
import { ROLE_NAME } from "@/lib/admin/copy";
import type { Me } from "@/lib/admin/types";
import { SITE } from "@/lib/site";
import Link from "next/link";

/** Shell only. Next keeps a layout between page changes, so each page runs its own access check as well. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = await adminGet<Me>("/me");
  return (
    <>
      {process.env.ADMIN_DEMO === "1" ? <p className="bg-[#f4c430] px-4 py-1.5 text-center text-sm font-medium text-[#14282b]">Local demo. Every number here is made up.</p> : null}
      <header className="sticky top-0 z-30 border-b bg-background">
        <div className="mx-auto max-w-[85rem] px-6">
          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            <Link href="/admin" className="font-semibold">{SITE.name} <span className="ml-1 bg-[#f4c430] px-1.5 py-0.5 text-xs text-[#14282b]">Admin</span></Link>
            <div className="flex items-center gap-3">
              {me.state === "ok" ? <span className="hidden text-sm text-muted-foreground sm:inline">{me.data.name ?? me.data.email} · {ROLE_NAME[me.data.role]}</span> : null}
              <ThemeToggle />
              <SignOut />
            </div>
          </div>
          <AdminNav staff={me.state === "ok" && me.data.role !== "official"} />
        </div>
      </header>
      <main className="mx-auto max-w-[85rem] space-y-4 px-6 py-6">{children}</main>
    </>
  );
}
