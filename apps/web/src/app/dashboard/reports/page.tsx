import { ReportsManager } from "@/components/dashboard/reports-manager";
import { Badge, PageHeader } from "@/components/ui/primitives";
import {
  resolveAuthenticatedSession,
  sessionToActorPrincipal,
} from "@/lib/auth-session";
import { loadReportsPageData } from "@/lib/domain-services";

export default async function ReportsPage() {
  const session = await resolveAuthenticatedSession();
  const actor = sessionToActorPrincipal(session);
  const { reports, tenant } = await loadReportsPageData(actor);

  const canGenerate =
    session.role === "owner" ||
    session.role === "admin" ||
    session.role === "security_lead" ||
    session.role === "engineer" ||
    session.role === "analyst";

  const canExport =
    session.role === "owner" ||
    session.role === "admin" ||
    session.role === "security_lead" ||
    session.role === "analyst";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Platform & Governance · Reports"
        title="Executive & Security Posture Reports"
        description="Compile tamper-evident SHA-256 posture reports from live tenant telemetry across operations, cybersecurity findings, AI workforce evaluations, and engineering releases."
        actions={
          <Badge tone="emerald">
            {tenant.name} · Append-Only Ledger
          </Badge>
        }
      />

      <ReportsManager
        initialReports={reports}
        canGenerate={canGenerate}
        canExport={canExport}
      />
    </div>
  );
}
