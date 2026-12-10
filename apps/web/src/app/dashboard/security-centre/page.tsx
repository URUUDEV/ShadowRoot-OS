import { SecurityCentreManager } from "@/components/dashboard/security-centre-manager";
import { PageHeader } from "@/components/ui/primitives";
import {
  resolveAuthenticatedSession,
  sessionToActorPrincipal,
} from "@/lib/auth-session";
import { loadSecurityCentrePageData } from "@/lib/domain-services";

export default async function SecurityCentrePage() {
  const session = await resolveAuthenticatedSession();
  const actor = sessionToActorPrincipal(session);
  const { engagements, findings, evidence, clients, projects } =
    await loadSecurityCentrePageData(actor);

  const canWrite =
    session.role === "owner" ||
    session.role === "admin" ||
    session.role === "security_lead" ||
    session.role === "analyst";

  const canUploadEvidence =
    session.role === "owner" ||
    session.role === "admin" ||
    session.role === "security_lead";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Operations · Sprint 2"
        title="Security Centre"
        description="Coordinate defensive and offensive security engagements, track findings, and manage private encrypted client evidence."
      />

      <SecurityCentreManager
        initialEngagements={engagements}
        initialFindings={findings}
        initialEvidence={evidence}
        clients={clients}
        projects={projects}
        canWrite={canWrite}
        canUploadEvidence={canUploadEvidence}
      />
    </div>
  );
}
