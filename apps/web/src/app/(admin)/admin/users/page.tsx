import { DataTable, LoadError, PageTitle } from "@/components/admin/parts";
import { InviteForm, RemoveForm } from "@/components/admin/UserForms";
import { Card } from "@/components/ui/Card";
import { adminGet } from "@/lib/admin/api";
import type { Users } from "@/lib/admin/types";
import { formatIst, MISSING } from "@/lib/format";

export default async function UsersPage() {
  const r = await adminGet<Users>("/users");
  if (r.state === "error") return <LoadError error={r.error} />;
  const { me, users, audit } = r.data;
  return (
    <>
      <PageTitle title="Admins" asOf={r.meta.generated_at}>
        Only these Google accounts can open the admin area. Removing one takes effect on that person&apos;s next click.
      </PageTitle>
      <Card title="Invite an admin"><InviteForm /></Card>
      <Card title="Admin list" padded={false}>
        <DataTable
          empty="The list is empty."
          columns={[{ head: "Email" }, { head: "Invited by" }, { head: "Invited" }, { head: "Access", right: true }]}
          rows={users.map((u) => ({
            key: u.email,
            cells: [u.email, u.invited_by, formatIst(u.invited_at), u.email === me ? "You" : <RemoveForm key="r" email={u.email} />],
          }))}
        />
      </Card>
      <Card title="Change log" padded={false}>
        <DataTable
          empty="No changes yet."
          columns={[{ head: "Time" }, { head: "Who" }, { head: "Action" }, { head: "On" }]}
          rows={audit.map((a) => ({ key: String(a.id), cells: [formatIst(a.at), a.actor, a.action, a.target ?? MISSING] }))}
        />
      </Card>
    </>
  );
}
