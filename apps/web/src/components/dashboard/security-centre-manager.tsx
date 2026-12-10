"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Badge, EmptyState, Panel } from "@/components/ui/primitives";

interface EngagementRow {
  id: string;
  engagementCode: string;
  clientName: string | null;
  projectKey: string | null;
  title: string;
  engagementType: string;
  classification: string;
  status: string;
  scopeSummary: string | null;
}

interface FindingRow {
  id: string;
  engagementId: string;
  engagementCode: string;
  findingCode: string;
  title: string;
  severity: string;
  status: string;
  affectedAsset: string | null;
  cvssScore: string | null;
  evidenceObjectId: string | null;
}

interface EvidenceRow {
  id: string;
  storageKey: string;
  sha256Checksum: string;
  mimeType: string;
  sizeBytes: number;
  classification: string;
}

interface ClientOption {
  id: string;
  clientCode: string;
  name: string;
}

interface ProjectOption {
  id: string;
  projectKey: string;
  name: string;
}

const ENGAGEMENT_TYPES = [
  "PENTEST",
  "RED_TEAM",
  "SOC_MONITORING",
  "INCIDENT_RESPONSE",
  "APPSEC_REVIEW",
  "CLOUD_AUDIT",
] as const;

const ENGAGEMENT_STATUSES = [
  "SCOPING",
  "ACTIVE",
  "REMEDIATION",
  "CLOSED",
] as const;

const FINDING_SEVERITIES = [
  "CRITICAL",
  "HIGH",
  "MEDIUM",
  "LOW",
  "INFO",
] as const;

const FINDING_STATUSES = [
  "OPEN",
  "IN_REMEDIATION",
  "VERIFIED",
  "ACCEPTED_RISK",
  "CLOSED",
] as const;

const CLASSIFICATIONS = [
  "CLIENT_SECURITY_EVIDENCE",
  "CONFIDENTIAL",
  "INTERNAL",
] as const;

function severityTone(sev: string): "rose" | "amber" | "blue" | "neutral" {
  if (sev === "CRITICAL") return "rose";
  if (sev === "HIGH") return "amber";
  if (sev === "MEDIUM") return "blue";
  return "neutral";
}

function bytesToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function SecurityCentreManager({
  initialEngagements,
  initialFindings,
  initialEvidence,
  clients,
  projects,
  canWrite,
  canUploadEvidence,
}: {
  initialEngagements: EngagementRow[];
  initialFindings: FindingRow[];
  initialEvidence: EvidenceRow[];
  clients: ClientOption[];
  projects: ProjectOption[];
  canWrite: boolean;
  canUploadEvidence: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Engagement form
  const [engagementCode, setEngagementCode] = useState("");
  const [engTitle, setEngTitle] = useState("");
  const [engagementType, setEngagementType] =
    useState<(typeof ENGAGEMENT_TYPES)[number]>("APPSEC_REVIEW");
  const [classification, setClassification] =
    useState<(typeof CLASSIFICATIONS)[number]>("CLIENT_SECURITY_EVIDENCE");
  const [clientId, setClientId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [scopeSummary, setScopeSummary] = useState("");

  // Finding form
  const [findingEngagementId, setFindingEngagementId] = useState(
    initialEngagements[0]?.id ?? ""
  );
  const [findingCode, setFindingCode] = useState("");
  const [findingTitle, setFindingTitle] = useState("");
  const [severity, setSeverity] =
    useState<(typeof FINDING_SEVERITIES)[number]>("HIGH");
  const [affectedAsset, setAffectedAsset] = useState("");
  const [cvssScore, setCvssScore] = useState("");
  const [findingEvidenceId, setFindingEvidenceId] = useState("");

  // Evidence upload
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [evidenceClassification, setEvidenceClassification] =
    useState<(typeof CLASSIFICATIONS)[number]>("CLIENT_SECURITY_EVIDENCE");

  async function handleCreateEngagement(e: FormEvent) {
    e.preventDefault();
    setBusy("eng");
    setError(null);
    setStatusNotice(null);
    try {
      const res = await fetch("/api/v1/security/engagements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          engagementCode: engagementCode.trim().toUpperCase(),
          title: engTitle.trim(),
          engagementType,
          classification,
          clientId: clientId || undefined,
          projectId: projectId || undefined,
          scopeSummary: scopeSummary.trim() || undefined,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to create security engagement.");
        return;
      }
      setEngagementCode("");
      setEngTitle("");
      setScopeSummary("");
      setStatusNotice("Security engagement registered.");
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function handleEngagementStatus(engagementId: string, status: string) {
    setBusy(engagementId);
    setError(null);
    try {
      const res = await fetch(`/api/v1/security/engagements/${engagementId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to update engagement status.");
        return;
      }
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function handleCreateFinding(e: FormEvent) {
    e.preventDefault();
    setBusy("finding");
    setError(null);
    setStatusNotice(null);
    try {
      const res = await fetch("/api/v1/security/findings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          engagementId: findingEngagementId,
          findingCode: findingCode.trim().toUpperCase(),
          title: findingTitle.trim(),
          severity,
          affectedAsset: affectedAsset.trim() || undefined,
          cvssScore: cvssScore.trim() || undefined,
          evidenceObjectId: findingEvidenceId || undefined,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to record security finding.");
        return;
      }
      setFindingCode("");
      setFindingTitle("");
      setAffectedAsset("");
      setCvssScore("");
      setStatusNotice("Security finding logged.");
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function handleFindingStatus(findingId: string, status: string) {
    setBusy(findingId);
    setError(null);
    try {
      const res = await fetch(`/api/v1/security/findings/${findingId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to update finding status.");
        return;
      }
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function handleUploadEvidence(e: FormEvent) {
    e.preventDefault();
    if (!selectedFile) return;
    setBusy("upload");
    setError(null);
    setStatusNotice(null);
    try {
      const buf = await selectedFile.arrayBuffer();
      const digest = await crypto.subtle.digest("SHA-256", buf);
      const sha256Hex = bytesToHex(digest);
      const safeName = selectedFile.name.replace(/[^a-zA-Z0-9._-]/g, "_");

      const initRes = await fetch("/api/v1/security/evidence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          artifactName: safeName,
          contentType: selectedFile.type || "application/octet-stream",
          sizeBytes: selectedFile.size,
          sha256Hex,
          classification: evidenceClassification,
        }),
      });

      const initJson = (await initRes.json()) as {
        error?: string;
        uploadUrl?: string;
        requiredHeaders?: Record<string, string>;
        evidence?: { id: string; storageKey: string };
      };
      if (!initRes.ok || !initJson.uploadUrl) {
        setError(initJson.error ?? "Failed to initiate private evidence upload.");
        return;
      }

      const putRes = await fetch(initJson.uploadUrl, {
        method: "PUT",
        headers: initJson.requiredHeaders ?? {},
        body: selectedFile,
      });

      if (!putRes.ok) {
        setError(
          `Metadata recorded (${initJson.evidence?.id ?? ""}), but object upload returned HTTP ${putRes.status}. Verify bucket CORS allows PUT from this origin.`
        );
        router.refresh();
        return;
      }

      setSelectedFile(null);
      setStatusNotice(
        `Uploaded private encrypted artifact: ${initJson.evidence?.storageKey ?? ""}`
      );
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Evidence upload failed."
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleDownloadEvidence(evidenceId: string) {
    setBusy(evidenceId);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/security/evidence/${evidenceId}/download-url`,
        { method: "POST" }
      );
      const json = (await res.json()) as { error?: string; url?: string };
      if (!res.ok || !json.url) {
        setError(json.error ?? "Failed to issue audited download URL.");
        return;
      }
      window.open(json.url, "_blank", "noopener,noreferrer");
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
      {statusNotice && (
        <div className="rounded-lg border border-[#00D9A0]/40 bg-[#00D9A0]/10 p-3 text-xs text-[#00D9A0]">
          {statusNotice}
        </div>
      )}

      {/* Engagements */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Panel
            title="Security Engagements"
            subtitle={`${initialEngagements.length} active & completed client security engagements`}
          >
            {initialEngagements.length === 0 ? (
              <EmptyState
                title="No security engagements registered"
                description="Launch a penetration test, SOC monitoring stream, incident response, or cloud audit."
              />
            ) : (
              <div className="space-y-3">
                {initialEngagements.map((eng) => (
                  <div
                    key={eng.id}
                    className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-[#26313D] bg-[#080B10] p-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-[#00D9A0]">
                          {eng.engagementCode}
                        </span>
                        <span className="text-sm font-semibold text-[#E8EDF2]">
                          {eng.title}
                        </span>
                        <Badge tone="blue">{eng.engagementType}</Badge>
                        <Badge tone="amber">{eng.classification}</Badge>
                      </div>
                      {eng.scopeSummary && (
                        <p className="text-xs text-slate-400">
                          {eng.scopeSummary}
                        </p>
                      )}
                      <p className="font-mono text-[11px] text-slate-500">
                        Client: {eng.clientName ?? "Internal"} · Project:{" "}
                        {eng.projectKey ?? "Standalone"}
                      </p>
                    </div>
                    {canWrite && (
                      <select
                        aria-label={`Status for ${eng.engagementCode}`}
                        disabled={busy === eng.id}
                        value={eng.status}
                        onChange={(e) =>
                          void handleEngagementStatus(eng.id, e.target.value)
                        }
                        className="rounded-lg border border-[#26313D] bg-[#121820] px-2.5 py-1.5 text-xs text-[#E8EDF2]"
                      >
                        {ENGAGEMENT_STATUSES.map((s) => (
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
          title="Register Security Engagement"
          subtitle="Scoped assessment or defensive monitoring contract"
        >
          {!canWrite ? (
            <p className="text-xs text-slate-400">
              Requires <code className="text-[#38BDF8]">security:write</code>.
            </p>
          ) : (
            <form
              onSubmit={(e) => void handleCreateEngagement(e)}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="mb-1 block text-slate-300">
                  Engagement Code
                </label>
                <input
                  required
                  value={engagementCode}
                  onChange={(e) => setEngagementCode(e.target.value)}
                  placeholder="SEC-ENG-001"
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 font-mono text-[#E8EDF2]"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-300">Title</label>
                <input
                  required
                  value={engTitle}
                  onChange={(e) => setEngTitle(e.target.value)}
                  placeholder="API & IAM External Penetration Test"
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-[#E8EDF2]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-slate-300">Type</label>
                  <select
                    value={engagementType}
                    onChange={(e) =>
                      setEngagementType(
                        e.target.value as (typeof ENGAGEMENT_TYPES)[number]
                      )
                    }
                    className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2 py-2 text-[#E8EDF2]"
                  >
                    {ENGAGEMENT_TYPES.map((t) => (
                      <option key={t}>{t}</option>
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
                  <label className="mb-1 block text-slate-300">Client</label>
                  <select
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2 py-2 text-[#E8EDF2]"
                  >
                    <option value="">Internal</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.clientCode}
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
                    <option value="">None</option>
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
                  Scope Summary
                </label>
                <textarea
                  rows={2}
                  value={scopeSummary}
                  onChange={(e) => setScopeSummary(e.target.value)}
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-[#E8EDF2]"
                />
              </div>
              <button
                type="submit"
                disabled={busy === "eng"}
                className="w-full rounded-lg bg-[#00D9A0] px-4 py-2 text-xs font-semibold text-[#080B10] hover:bg-[#00D9A0]/90 disabled:opacity-50"
              >
                {busy === "eng" ? "Registering..." : "Create Engagement"}
              </button>
            </form>
          )}
        </Panel>
      </div>

      {/* Findings & Evidence */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Panel
            title="Vulnerability & Incident Findings"
            subtitle={`${initialFindings.length} tracked findings across tenant engagements`}
          >
            {initialFindings.length === 0 ? (
              <EmptyState
                title="No security findings logged"
                description="Log findings linked to active engagements and private evidence artifacts."
              />
            ) : (
              <div className="space-y-3">
                {initialFindings.map((f) => (
                  <div
                    key={f.id}
                    className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-[#26313D] bg-[#080B10] p-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={severityTone(f.severity)}>
                          {f.severity}
                        </Badge>
                        <span className="font-mono text-xs text-[#38BDF8]">
                          {f.findingCode}
                        </span>
                        <span className="text-sm font-semibold text-[#E8EDF2]">
                          {f.title}
                        </span>
                      </div>
                      <p className="font-mono text-[11px] text-slate-400">
                        Engagement: {f.engagementCode} · Asset:{" "}
                        {f.affectedAsset ?? "unspecified"}
                        {f.cvssScore ? ` · CVSS ${f.cvssScore}` : ""}
                      </p>
                    </div>
                    {canWrite && (
                      <select
                        aria-label={`Status for ${f.findingCode}`}
                        disabled={busy === f.id}
                        value={f.status}
                        onChange={(e) =>
                          void handleFindingStatus(f.id, e.target.value)
                        }
                        className="rounded-lg border border-[#26313D] bg-[#121820] px-2.5 py-1.5 text-xs text-[#E8EDF2]"
                      >
                        {FINDING_STATUSES.map((s) => (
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
          title="Log Security Finding"
          subtitle="Attach finding directly to an engagement & evidence object"
        >
          {!canWrite || initialEngagements.length === 0 ? (
            <p className="text-xs text-slate-400">
              {initialEngagements.length === 0
                ? "Create a security engagement first."
                : "Requires security:write permission."}
            </p>
          ) : (
            <form
              onSubmit={(e) => void handleCreateFinding(e)}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="mb-1 block text-slate-300">Engagement</label>
                <select
                  required
                  value={findingEngagementId}
                  onChange={(e) => setFindingEngagementId(e.target.value)}
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 text-[#E8EDF2]"
                >
                  {initialEngagements.map((eng) => (
                    <option key={eng.id} value={eng.id}>
                      {eng.engagementCode} — {eng.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-slate-300">Code</label>
                  <input
                    required
                    value={findingCode}
                    onChange={(e) => setFindingCode(e.target.value)}
                    placeholder="FND-001"
                    className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 font-mono text-[#E8EDF2]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">Severity</label>
                  <select
                    value={severity}
                    onChange={(e) =>
                      setSeverity(
                        e.target.value as (typeof FINDING_SEVERITIES)[number]
                      )
                    }
                    className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 text-[#E8EDF2]"
                  >
                    {FINDING_SEVERITIES.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-slate-300">Title</label>
                <input
                  required
                  value={findingTitle}
                  onChange={(e) => setFindingTitle(e.target.value)}
                  placeholder="Missing TLS hostname verification"
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-[#E8EDF2]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-slate-300">
                    Affected Asset
                  </label>
                  <input
                    value={affectedAsset}
                    onChange={(e) => setAffectedAsset(e.target.value)}
                    placeholder="api.client.example"
                    className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 text-[#E8EDF2]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">CVSS</label>
                  <input
                    value={cvssScore}
                    onChange={(e) => setCvssScore(e.target.value)}
                    placeholder="8.6"
                    className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 font-mono text-[#E8EDF2]"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-slate-300">
                  Evidence Object (Optional)
                </label>
                <select
                  value={findingEvidenceId}
                  onChange={(e) => setFindingEvidenceId(e.target.value)}
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 text-[#E8EDF2]"
                >
                  <option value="">None</option>
                  {initialEvidence.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.storageKey.split("/").slice(-1)[0]} (
                      {ev.classification})
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={busy === "finding"}
                className="w-full rounded-lg bg-[#38BDF8] px-4 py-2 text-xs font-semibold text-[#080B10] hover:bg-[#38BDF8]/90 disabled:opacity-50"
              >
                {busy === "finding" ? "Logging..." : "Record Finding"}
              </button>
            </form>
          )}
        </Panel>
      </div>

      {/* Private S3/R2 Evidence Vault */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Panel
            title="Private Client Security Evidence Vault"
            subtitle="Encrypted S3/R2 storage · zero public buckets · bounded <= 900s audited presigned downloads"
          >
            {initialEvidence.length === 0 ? (
              <EmptyState
                title="No evidence artifacts uploaded"
                description="Upload encrypted scan reports or PoC logs to private tenant storage."
              />
            ) : (
              <div className="space-y-2.5">
                {initialEvidence.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#26313D] bg-[#080B10] p-3 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="amber">{ev.classification}</Badge>
                        <span className="truncate font-mono text-[#E8EDF2]">
                          {ev.storageKey}
                        </span>
                      </div>
                      <p className="font-mono text-[11px] text-slate-400">
                        SHA-256: {ev.sha256Checksum.slice(0, 20)}... ·{" "}
                        {ev.mimeType} · {ev.sizeBytes} bytes
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy === ev.id}
                      onClick={() => void handleDownloadEvidence(ev.id)}
                      className="rounded border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-3 py-1.5 font-mono text-[11px] text-[#38BDF8] hover:bg-[#38BDF8]/20 disabled:opacity-50"
                    >
                      {busy === ev.id ? "Signing..." : "Presigned Download"}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>

        <Panel
          title="Upload Private Evidence"
          subtitle="Computes SHA-256 in browser + registers audited storage key"
        >
          {!canUploadEvidence ? (
            <p className="text-xs text-slate-400">
              Requires <code className="text-[#38BDF8]">security:evidence_write</code>.
            </p>
          ) : (
            <form
              onSubmit={(e) => void handleUploadEvidence(e)}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="mb-1 block text-slate-300">
                  Data Classification
                </label>
                <select
                  value={evidenceClassification}
                  onChange={(e) =>
                    setEvidenceClassification(
                      e.target.value as (typeof CLASSIFICATIONS)[number]
                    )
                  }
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 text-[#E8EDF2]"
                >
                  {CLASSIFICATIONS.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-slate-300">
                  Artifact File
                </label>
                <input
                  type="file"
                  required
                  onChange={(e) =>
                    setSelectedFile(e.target.files?.[0] ?? null)
                  }
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-[#E8EDF2]"
                />
              </div>
              <button
                type="submit"
                disabled={!selectedFile || busy === "upload"}
                className="w-full rounded-lg bg-[#00D9A0] px-4 py-2 text-xs font-semibold text-[#080B10] hover:bg-[#00D9A0]/90 disabled:opacity-50"
              >
                {busy === "upload"
                  ? "Signing & Uploading..."
                  : "Upload Encrypted Artifact"}
              </button>
            </form>
          )}
        </Panel>
      </div>
    </div>
  );
}
