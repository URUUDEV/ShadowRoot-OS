import { CommandCentreManager } from "@/components/dashboard/command-centre-manager";
import { PageHeader } from "@/components/ui/primitives";
import {
  resolveAuthenticatedSession,
  sessionToActorPrincipal,
} from "@/lib/auth-session";
import { loadCommandCentrePageData } from "@/lib/domain-services";

export default async function CommandCentrePage() {
  const session = await resolveAuthenticatedSession();
  const actor = sessionToActorPrincipal(session);
  const { agents, workflowRuns, tasks, projects } =
    await loadCommandCentrePageData(actor);

  const canToggleRuntime =
    session.role === "owner" ||
    session.role === "admin" ||
    session.role === "security_lead";

  const canDispatch =
    session.role === "owner" ||
    session.role === "admin" ||
    session.role === "security_lead" ||
    session.role === "engineer";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Operations · Sprint 2 Controlled Runtime"
        title="Command Centre"
        description="Activate controlled L1/L2 agent runtimes under AAL2 MFA, dispatch BullMQ + LangGraph runs, and monitor human approval gates."
      />

      <CommandCentreManager
        initialAgents={agents}
        initialRuns={workflowRuns}
        tasks={tasks}
        projects={projects}
        canToggleRuntime={canToggleRuntime}
        canDispatch={canDispatch}
        sessionAal={session.aal}
      />
    </div>
  );
}
