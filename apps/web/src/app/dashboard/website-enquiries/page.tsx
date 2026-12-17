import { listTenantMembers, listWebsiteEnquiries } from "@shadowroot/core";
import { WebsiteInbox } from "@/components/dashboard/website-inbox";
import { Badge, PageHeader } from "@/components/ui/primitives";
import {
  resolveAuthenticatedSession,
  sessionToActorPrincipal,
} from "@/lib/auth-session";
import { getServerDatabase } from "@/lib/server-services";

export default async function WebsiteEnquiriesPage() {
  const session = await resolveAuthenticatedSession();
  const actor = sessionToActorPrincipal(session);
  const { dbHandle } = getServerDatabase();

  const [enquiries, members] = await Promise.all([
    listWebsiteEnquiries(dbHandle.db, actor),
    listTenantMembers(dbHandle.db, actor).catch(() => []),
  ]);

  const activeMembers = members
    .filter((m) => m.status === "ACTIVE" && (m.role === "owner" || m.role === "admin"))
    .map((m) => ({
      userId: m.userId,
      label: m.fullName
        ? `${m.fullName} (${m.role})`
        : `${m.email ?? m.userId.slice(0, 8)} (${m.role})`,
    }));

  const canWrite = session.role === "owner" || session.role === "admin";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Operations · Coordinated Intake & Triage"
        title="Website Enquiries & Daily Follow-Up"
        description="Review signed website enquiries, separate verification records from customer leads, assign handlers, and record next actions, contact outcomes, and closure decisions."
        actions={<Badge tone="emerald">Contract: shadowroot.website-intake.v1</Badge>}
      />

      <WebsiteInbox
        enquiries={JSON.parse(JSON.stringify(enquiries))}
        members={activeMembers}
        canWrite={canWrite}
      />
    </div>
  );
}
