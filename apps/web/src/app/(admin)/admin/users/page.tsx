import { DataTable, LoadError, PageTitle } from "@/components/admin/parts";
import { InviteForm, RemoveForm } from "@/components/admin/UserForms";
import { Card } from "@/components/ui/Card";
import { adminGet } from "@/lib/admin/api";
import { OFFICIAL_RULE, ROLE_NAME, ROLE_NOTES } from "@/lib/admin/copy";
import type { Users } from "@/lib/admin/types";
import { formatIst, MISSING } from "@/lib/format";

export default async function UsersPage() {
  const r = await adminGet<Users>("/users");
  if (r.state === "error") return <LoadError error={r.error} />;
  const { me, users, audit } = r.data;
  const boss = me.role === "system_admin";
  return (
    <>
      <PageTitle title="People" asOf={r.meta.generated_at}>
        Who can open the admin area. Removing someone takes effect on that person&apos;s next click.
      </PageTitle>
      <Card className="rounded-2xl" title="Roles" subtitle={OFFICIAL_RULE} padded={false}>
        <DataTable empty="" columns={[{ head: "Role" }, { head: "Can do" }]} rows={ROLE_NOTES.map((n) => ({ key: n.role, cells: [n.role, n.can] }))} />
      </Card>
      <Card className="rounded-2xl" title="Add a person"><InviteForm roles={boss ? ["system_admin", "admin", "official"] : ["official"]} /></Card>
      <Card className="rounded-2xl" title="People with access" padded={false}>
        <DataTable
          empty="The list is empty."
          columns={[{ head: "Name" }, { head: "Email" }, { head: "Role" }, { head: "Added by" }, { head: "Added" }, { head: "Access", right: true }]}
          rows={users.map((u) => ({
            key: u.email,
            cells: [u.name ?? MISSING, u.email, ROLE_NAME[u.role], u.invited_by, formatIst(u.invited_at),
              u.email === me.email ? "You" : u.role === "blocked" ? "Add again to allow" : boss || u.role === "official" ? <RemoveForm key="r" email={u.email} /> : "System admin only"],
          }))}
        />
      </Card>
      <Card className="rounded-2xl" title="Change log" padded={false}>
        <DataTable
          empty="No changes yet."
          columns={[{ head: "Time" }, { head: "Who" }, { head: "Action" }, { head: "On" }]}
          rows={audit.map((a) => ({ key: String(a.id), cells: [formatIst(a.at), a.actor, a.action, a.target ?? MISSING] }))}
        />
      </Card>
    </>
  );
}
