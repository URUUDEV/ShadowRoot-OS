import { AgentsManager } from "@/components/dashboard/agents-manager";
import { PageHeader } from "@/components/ui/primitives";
import {
  resolveAuthenticatedSession,
  sessionToActorPrincipal,
} from "@/lib/auth-session";
import { loadAgentsPageData } from "@/lib/domain-services";

export default async function AiWorkforcePage() {
  const session = await resolveAuthenticatedSession();
  const actor = sessionToActorPrincipal(session);
  const { agents, departments, members } = await loadAgentsPageData(actor);

  const canRegister =
    session.role === "owner" ||
    session.role === "admin" ||
    session.role === "security_lead" ||
    session.role === "engineer";

  return (
    <div>
      <PageHeader
        eyebrow="Controlled Autonomy"
        title="AI Workforce Registry"
        description="Manage specialist AI agent identities, L1–L4 autonomy levels, human supervisors, and versioned configurations."
      />
      <AgentsManager
        initialAgents={agents}
        departments={departments.filter((d) => d.status === "ACTIVE")}
        members={members}
        currentUserId={session.userId}
        canRegister={canRegister}
      />
    </div>
  );
}
