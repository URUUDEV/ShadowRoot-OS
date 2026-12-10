import { ClientsManager } from "@/components/dashboard/clients-manager";
import { PageHeader } from "@/components/ui/primitives";
import {
  resolveAuthenticatedSession,
  sessionToActorPrincipal,
} from "@/lib/auth-session";
import { loadClientsPageData } from "@/lib/domain-services";

export default async function ClientsPage() {
  const session = await resolveAuthenticatedSession();
  const actor = sessionToActorPrincipal(session);
  const { clients, projects } = await loadClientsPageData(actor);

  const projectCountsByClient: Record<string, number> = {};
  for (const p of projects) {
    if (p.clientId) {
      projectCountsByClient[p.clientId] =
        (projectCountsByClient[p.clientId] ?? 0) + 1;
    }
  }

  const canWrite = session.role === "owner" || session.role === "admin";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Workforce & Delivery · Sprint 2"
        title="Clients"
        description="Manage tenant-isolated enterprise accounts, Academy cohorts, primary contacts, and enquiry conversions."
      />

      <ClientsManager
        initialClients={clients}
        projectCountsByClient={projectCountsByClient}
        canWrite={canWrite}
      />
    </div>
  );
}
