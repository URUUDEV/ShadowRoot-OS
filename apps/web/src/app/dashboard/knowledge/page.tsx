import { KnowledgeManager } from "@/components/dashboard/knowledge-manager";
import { PageHeader } from "@/components/ui/primitives";
import {
  resolveAuthenticatedSession,
  sessionToActorPrincipal,
} from "@/lib/auth-session";
import { loadKnowledgePageData } from "@/lib/domain-services";

export default async function KnowledgePage() {
  const session = await resolveAuthenticatedSession();
  const actor = sessionToActorPrincipal(session);
  const { documents, departments, projects } =
    await loadKnowledgePageData(actor);

  const canWrite =
    session.role === "owner" ||
    session.role === "admin" ||
    session.role === "security_lead" ||
    session.role === "engineer" ||
    session.role === "analyst";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Platform & Governance · Sprint 3"
        title="Knowledge Base & Runbooks"
        description="Tenant-isolated RAG corpus with pre-embedding secret redaction, pgvector HNSW cosine indexing, and PostgreSQL full-text hybrid search."
      />

      <KnowledgeManager
        initialDocuments={documents}
        departments={departments}
        projects={projects}
        canWrite={canWrite}
      />
    </div>
  );
}
