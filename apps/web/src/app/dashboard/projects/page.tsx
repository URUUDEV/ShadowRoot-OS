import { ProjectsManager } from "@/components/dashboard/projects-manager";
import { PageHeader } from "@/components/ui/primitives";
import {
  resolveAuthenticatedSession,
  sessionToActorPrincipal,
} from "@/lib/auth-session";
import { loadProjectsPageData } from "@/lib/domain-services";

export default async function ProjectsPage() {
  const session = await resolveAuthenticatedSession();
  const actor = sessionToActorPrincipal(session);
  const { projects, clients, departments } = await loadProjectsPageData(actor);

  const canWrite =
    session.role === "owner" ||
    session.role === "admin" ||
    session.role === "engineer";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Workforce & Delivery · Sprint 2"
        title="Projects"
        description="Coordinate engineering, cybersecurity, AI automation, cloud, and Academy delivery streams across departments."
      />

      <ProjectsManager
        initialProjects={projects}
        clients={clients}
        departments={departments}
        canWrite={canWrite}
      />
    </div>
  );
}
