import { EngineeringManager } from "@/components/dashboard/engineering-manager";
import { PageHeader } from "@/components/ui/primitives";
import {
  resolveAuthenticatedSession,
  sessionToActorPrincipal,
} from "@/lib/auth-session";
import { loadEngineeringPageData } from "@/lib/domain-services";

export default async function EngineeringPage() {
  const session = await resolveAuthenticatedSession();
  const actor = sessionToActorPrincipal(session);
  const { repositories, releases, departments, projects } =
    await loadEngineeringPageData(actor);

  const canWrite =
    session.role === "owner" ||
    session.role === "admin" ||
    session.role === "engineer";

  const canPromoteRelease =
    session.role === "owner" ||
    session.role === "admin" ||
    session.role === "security_lead" ||
    session.role === "engineer";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Workforce & Delivery · Sprint 3"
        title="Software Engineering & Release Gates"
        description="Track repository CI posture, enforce security gates, and require human AAL2 approval before promoting production releases."
      />

      <EngineeringManager
        initialRepositories={repositories}
        initialReleases={releases}
        departments={departments}
        projects={projects}
        canWrite={canWrite}
        canPromoteRelease={canPromoteRelease}
        sessionAal={session.aal}
      />
    </div>
  );
}
