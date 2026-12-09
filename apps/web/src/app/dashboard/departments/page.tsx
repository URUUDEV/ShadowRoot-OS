import { DepartmentsManager } from "@/components/dashboard/departments-manager";
import { PageHeader } from "@/components/ui/primitives";
import {
  resolveAuthenticatedSession,
  sessionToActorPrincipal,
} from "@/lib/auth-session";
import { loadDepartmentsPageData } from "@/lib/domain-services";

export default async function DepartmentsPage() {
  const session = await resolveAuthenticatedSession();
  const actor = sessionToActorPrincipal(session);
  const { departments } = await loadDepartmentsPageData(actor);

  const canWrite =
    session.role === "owner" ||
    session.role === "admin" ||
    session.role === "engineer";

  return (
    <div>
      <PageHeader
        eyebrow="Workforce & Structure"
        title="Departments"
        description="Define organizational units that scope agent supervision, task ownership, and resource-level RBAC."
      />
      <DepartmentsManager
        initialDepartments={departments}
        canWrite={canWrite}
      />
    </div>
  );
}
