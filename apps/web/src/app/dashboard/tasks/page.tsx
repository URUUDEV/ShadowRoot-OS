import { TasksManager } from "@/components/dashboard/tasks-manager";
import { PageHeader } from "@/components/ui/primitives";
import {
  resolveAuthenticatedSession,
  sessionToActorPrincipal,
} from "@/lib/auth-session";
import { loadTasksPageData } from "@/lib/domain-services";

export default async function TasksPage() {
  const session = await resolveAuthenticatedSession();
  const actor = sessionToActorPrincipal(session);
  const { tasks, departments, agents } = await loadTasksPageData(actor);

  const canWrite = session.role !== "viewer";

  return (
    <div>
      <PageHeader
        eyebrow="Operations & Execution"
        title="Task Management"
        description="Track operational tasks with immutable event history, department scoping, and human approval gates."
      />
      <TasksManager
        initialTasks={tasks}
        departments={departments.filter((d) => d.status === "ACTIVE")}
        agents={agents}
        canWrite={canWrite}
      />
    </div>
  );
}
