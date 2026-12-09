import { ApprovalsManager } from "@/components/dashboard/approvals-manager";
import { PageHeader } from "@/components/ui/primitives";
import {
  resolveAuthenticatedSession,
  sessionToActorPrincipal,
} from "@/lib/auth-session";
import { loadApprovalsPageData } from "@/lib/domain-services";

export default async function ApprovalsPage() {
  const session = await resolveAuthenticatedSession();
  const actor = sessionToActorPrincipal(session);
  const { approvals } = await loadApprovalsPageData(actor);

  const canDecide =
    session.role === "owner" ||
    session.role === "admin" ||
    session.role === "security_lead";

  return (
    <div>
      <PageHeader
        eyebrow="Controlled Autonomy"
        title="Approvals"
        description="Explicit human decision gate for L4 critical agent actions and high-risk operational tasks."
      />
      <ApprovalsManager initialApprovals={approvals} canDecide={canDecide} />
    </div>
  );
}
