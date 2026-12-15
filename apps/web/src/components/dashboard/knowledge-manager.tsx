"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Badge, EmptyState, Panel } from "@/components/ui/primitives";

interface KnowledgeDocRow {
  id: string;
  docCode: string;
  title: string;
  category: string;
  classification: string;
  status: string;
  departmentCode: string | null;
  projectKey: string | null;
  tags: string[];
  summary: string | null;
  chunkCount: number;
  redactionApplied: boolean;
}

interface SearchHit {
  chunkId: string;
  documentId: string;
  docCode: string;
  title: string;
  category: string;
  classification: string;
  chunkIndex: number;
  snippet: string;
  vectorScore: number;
  keywordScore: number;
  combinedScore: number;
}

interface DepartmentOption {
  id: string;
  code: string;
  name: string;
}

interface ProjectOption {
  id: string;
  projectKey: string;
  name: string;
}

const CATEGORIES = [
  "RUNBOOK",
  "ARCHITECTURE",
  "PLAYBOOK",
  "POLICY",
  "POSTMORTEM",
] as const;

const CLASSIFICATIONS = [
  "INTERNAL",
  "PUBLIC",
  "CONFIDENTIAL",
  "CLIENT_SECURITY_EVIDENCE",
] as const;

const DOC_STATUSES = ["VERIFIED", "DRAFT", "ARCHIVED"] as const;

export function KnowledgeManager({
  initialDocuments,
  departments,
  projects,
  canWrite,
}: {
  initialDocuments: KnowledgeDocRow[];
  departments: DepartmentOption[];
  projects: ProjectOption[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Search state
  const [query, setQuery] = useState("");
  const [searchCategory, setSearchCategory] = useState<string>("");
  const [searchEngine, setSearchEngine] = useState<string | null>(null);
  const [hits, setHits] = useState<SearchHit[] | null>(null);

  // Ingest state
  const [docCode, setDocCode] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] =
    useState<(typeof CATEGORIES)[number]>("RUNBOOK");
  const [classification, setClassification] =
    useState<(typeof CLASSIFICATIONS)[number]>("INTERNAL");
  const [departmentId, setDepartmentId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [tagsRaw, setTagsRaw] = useState("");
  const [summary, setSummary] = useState("");
  const [body, setBody] = useState("");

  async function handleSearch(e: FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    setBusy("search");
    setError(null);
    try {
      const res = await fetch("/api/v1/knowledge/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: query.trim(),
          category: searchCategory || undefined,
          limit: 8,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        retrievalEngine?: string;
        hits?: SearchHit[];
      };
      if (!res.ok) {
        setError(json.error ?? "Knowledge query failed.");
        return;
      }
      setSearchEngine(json.retrievalEngine ?? null);
      setHits(json.hits ?? []);
    } finally {
      setBusy(null);
    }
  }

  async function handleIngest(e: FormEvent) {
    e.preventDefault();
    setBusy("ingest");
    setError(null);
    setNotice(null);
    try {
      const tags = tagsRaw
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await fetch("/api/v1/knowledge/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          docCode: docCode.trim().toUpperCase(),
          title: title.trim(),
          category,
          classification,
          departmentId: departmentId || undefined,
          projectId: projectId || undefined,
          tags,
          summary: summary.trim() || undefined,
          body: body.trim(),
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        document?: {
          docCode: string;
          chunkCount: number;
          redactionApplied: boolean;
        };
      };
      if (!res.ok) {
        setError(json.error ?? "Failed to ingest knowledge document.");
        return;
      }
      setDocCode("");
      setTitle("");
      setTagsRaw("");
      setSummary("");
      setBody("");
      setNotice(
        `Indexed ${json.document?.docCode ?? ""} into ${
          json.document?.chunkCount ?? 0
        } vector chunks${
          json.document?.redactionApplied
            ? " (automatic secret redaction applied prior to embedding)"
            : ""
        }.`
      );
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function handleStatusChange(documentId: string, status: string) {
    setBusy(documentId);
    setError(null);
    try {
      const res = await fetch(`/api/v1/knowledge/documents/${documentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to update document status.");
        return;
      }
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/40 bg-rose-950/50 p-3 text-xs text-rose-200"
        >
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-[#00D9A0]/40 bg-[#00D9A0]/10 p-3 text-xs text-[#00D9A0]">
          {notice}
        </div>
      )}

      {/* Semantic + Keyword Hybrid Search */}
      <Panel
        title="Semantic Runbook & Knowledge Retrieval (pgvector HNSW + FTS)"
        subtitle="Tenant-partitioned hybrid cosine & full-text search across verified operational runbooks and security playbooks."
      >
        <form
          onSubmit={(e) => void handleSearch(e)}
          className="flex flex-wrap items-end gap-3 text-xs"
        >
          <div className="min-w-[240px] flex-1">
            <label className="mb-1 block text-slate-300">
              Natural-Language or Technical Query
            </label>
            <input
              required
              minLength={2}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="incident containment credential rotation procedure"
              className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-[#E8EDF2]"
            />
          </div>
          <div className="w-44">
            <label className="mb-1 block text-slate-300">Category Filter</label>
            <select
              value={searchCategory}
              onChange={(e) => setSearchCategory(e.target.value)}
              className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 text-[#E8EDF2]"
            >
              <option value="">All Categories</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={busy === "search"}
            className="rounded-lg bg-[#38BDF8] px-5 py-2 text-xs font-semibold text-[#080B10] transition-colors hover:bg-[#38BDF8]/90 disabled:opacity-50"
          >
            {busy === "search" ? "Searching..." : "Retrieve Context"}
          </button>
        </form>

        {hits !== null && (
          <div className="mt-4 space-y-2.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>
                {hits.length} matched chunk{hits.length === 1 ? "" : "s"}
              </span>
              {searchEngine && (
                <Badge tone="cyan">Engine: {searchEngine}</Badge>
              )}
            </div>
            {hits.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[#26313D] bg-[#080B10] p-4 text-xs text-slate-400">
                No verified chunks matched your query in this tenant workspace.
              </p>
            ) : (
              hits.map((hit) => (
                <div
                  key={hit.chunkId}
                  className="rounded-lg border border-[#26313D] bg-[#080B10] p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[#00D9A0]">
                        {hit.docCode}#chunk-{hit.chunkIndex}
                      </span>
                      <span className="font-semibold text-[#E8EDF2]">
                        {hit.title}
                      </span>
                      <Badge tone="blue">{hit.category}</Badge>
                      <Badge tone="amber">{hit.classification}</Badge>
                    </div>
                    <span className="font-mono text-[11px] text-[#38BDF8]">
                      score {hit.combinedScore.toFixed(3)} (vec{" "}
                      {hit.vectorScore.toFixed(3)} / fts{" "}
                      {hit.keywordScore.toFixed(3)})
                    </span>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-slate-300">
                    {hit.snippet}
                  </p>
                </div>
              ))
            )}
          </div>
        )}
      </Panel>

      {/* Catalog + Ingest */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Panel
            title="Verified Runbooks, Playbooks & Architecture Corpus"
            subtitle={`${initialDocuments.length} tenant-scoped documents · secrets automatically scrubbed before vector indexing`}
          >
            {initialDocuments.length === 0 ? (
              <EmptyState
                title="No knowledge documents indexed"
                description="Ingest operational runbooks, security playbooks, or architecture specifications on the right."
              />
            ) : (
              <div className="space-y-3">
                {initialDocuments.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-[#26313D] bg-[#080B10] p-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-[#38BDF8]">
                          {doc.docCode}
                        </span>
                        <span className="text-sm font-semibold text-[#E8EDF2]">
                          {doc.title}
                        </span>
                        <Badge tone="blue">{doc.category}</Badge>
                        <Badge tone="amber">{doc.classification}</Badge>
                        {doc.redactionApplied && (
                          <Badge tone="rose">Redacted Secrets</Badge>
                        )}
                      </div>
                      {doc.summary && (
                        <p className="text-xs text-slate-400">{doc.summary}</p>
                      )}
                      <p className="font-mono text-[11px] text-slate-500">
                        {doc.chunkCount} chunks · Dept:{" "}
                        {doc.departmentCode ?? "Global"} · Project:{" "}
                        {doc.projectKey ?? "Platform"}
                        {doc.tags.length > 0
                          ? ` · Tags: ${doc.tags.join(", ")}`
                          : ""}
                      </p>
                    </div>
                    {canWrite && (
                      <select
                        aria-label={`Status for ${doc.docCode}`}
                        disabled={busy === doc.id}
                        value={doc.status}
                        onChange={(e) =>
                          void handleStatusChange(doc.id, e.target.value)
                        }
                        className="rounded-lg border border-[#26313D] bg-[#121820] px-2.5 py-1.5 text-xs text-[#E8EDF2]"
                      >
                        {DOC_STATUSES.map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>

        <Panel
          title="Ingest Knowledge Document"
          subtitle="Scrubs credentials, chunks text, and indexes 256-dim vectors"
        >
          {!canWrite ? (
            <p className="text-xs text-slate-400">
              Requires <code className="text-[#38BDF8]">knowledge:write</code>.
            </p>
          ) : (
            <form
              onSubmit={(e) => void handleIngest(e)}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="mb-1 block text-slate-300">Document Code</label>
                <input
                  required
                  value={docCode}
                  onChange={(e) => setDocCode(e.target.value)}
                  placeholder="RB-IR-CONTAINMENT-01"
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 font-mono text-[#E8EDF2]"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-300">Title</label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Cloud Token Compromise Containment Runbook"
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-[#E8EDF2]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-slate-300">Category</label>
                  <select
                    value={category}
                    onChange={(e) =>
                      setCategory(
                        e.target.value as (typeof CATEGORIES)[number]
                      )
                    }
                    className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2 py-2 text-[#E8EDF2]"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">
                    Classification
                  </label>
                  <select
                    value={classification}
                    onChange={(e) =>
                      setClassification(
                        e.target.value as (typeof CLASSIFICATIONS)[number]
                      )
                    }
                    className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2 py-2 text-[#E8EDF2]"
                  >
                    {CLASSIFICATIONS.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-slate-300">Department</label>
                  <select
                    value={departmentId}
                    onChange={(e) => setDepartmentId(e.target.value)}
                    className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2 py-2 text-[#E8EDF2]"
                  >
                    <option value="">Global</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">Project</label>
                  <select
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2 py-2 text-[#E8EDF2]"
                  >
                    <option value="">Platform</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.projectKey}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-slate-300">
                  Tags (comma-separated)
                </label>
                <input
                  value={tagsRaw}
                  onChange={(e) => setTagsRaw(e.target.value)}
                  placeholder="incident-response, iam, containment"
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-[#E8EDF2]"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-300">Summary</label>
                <input
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Immediate triage steps when an OAuth or CI token leaks."
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-[#E8EDF2]"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-300">
                  Runbook / Document Body
                </label>
                <textarea
                  required
                  minLength={20}
                  rows={5}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Step 1: Revoke active session tokens..."
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-[#E8EDF2]"
                />
              </div>
              <button
                type="submit"
                disabled={busy === "ingest"}
                className="w-full rounded-lg bg-[#00D9A0] px-4 py-2 text-xs font-semibold text-[#080B10] hover:bg-[#00D9A0]/90 disabled:opacity-50"
              >
                {busy === "ingest"
                  ? "Redacting & Indexing..."
                  : "Ingest & Index Vectors"}
              </button>
            </form>
          )}
        </Panel>
      </div>
    </div>
  );
}
