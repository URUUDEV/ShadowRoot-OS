import { PersonalAuditPanel } from "@/components/dashboard/personal-audit-panel";
import { loadPersonalDesk } from "@shadowroot/core";
import { PersonalDeskManager } from "@/components/dashboard/personal-desk-manager";
import { PageHeader } from "@/components/ui/primitives";
import { resolveAuthenticatedSession, sessionToActorPrincipal } from "@/lib/auth-session";
import { getServerDatabase } from "@/lib/server-services";

export const dynamic = "force-dynamic";

export default async function PersonalDeskPage() {
  const session = await resolveAuthenticatedSession();
  const actor = sessionToActorPrincipal(session);
  const desk = await loadPersonalDesk(getServerDatabase().dbHandle.db, actor);
  const scope = { tenantId: session.activeTenantId, userId: session.userId };
  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Workspace · Private" title="Personal Operating Desk"
        description="Your account-only priorities and actions in this workspace." />
      <PersonalDeskManager key={scope.tenantId + ":" + scope.userId} scope={scope} initial={desk} />
      <PersonalAuditPanel key={scope.tenantId + ":" + scope.userId}
        signingConfigured={Boolean(process.env.PERSONAL_AUDIT_ML_DSA_PRIVATE_KEY)} />
    </div>
  );
}
