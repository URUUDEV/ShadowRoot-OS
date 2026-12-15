import { IntegrationsManager } from "@/components/dashboard/integrations-manager";
import { Badge, PageHeader } from "@/components/ui/primitives";
import {
  resolveAuthenticatedSession,
  sessionToActorPrincipal,
} from "@/lib/auth-session";
import { loadIntegrationsPageData } from "@/lib/domain-services";

export default async function IntegrationsPage() {
  const session = await resolveAuthenticatedSession();
  const actor = sessionToActorPrincipal(session);
  const { integrations, tenant } = await loadIntegrationsPageData(actor);

  const canManage =
    session.role === "owner" ||
    session.role === "admin" ||
    session.role === "security_lead";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Platform & Governance · Integrations"
        title="Governed Connectors & Runtime Secret Bindings"
        description="Manage external intake, model gateway, source control, telemetry, and vault connectors with env-key-only credential references, ZDR privacy gates, and AAL2 MFA enforcement."
        actions={
          <Badge tone="blue">
            {integrations.filter((i) => i.status === "ACTIVE").length} Active
            Connectors
          </Badge>
        }
      />

      <IntegrationsManager
        initialIntegrations={integrations}
        canManage={canManage}
        sessionAal={session.aal}
        mfaRequiredForPrivileged={tenant.mfaRequiredForPrivileged}
        allowExternalAiSecurityData={tenant.allowExternalAiSecurityData}
      />
    </div>
  );
}
