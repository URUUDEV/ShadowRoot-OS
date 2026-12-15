"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Badge, EmptyState, Panel } from "@/components/ui/primitives";

interface ReportRow {
  id: string;
  reportCode: string;
  title: string;
  reportType: string;
  classification: string;
  metricsSnapshot: Record<string, unknown>;
  markdownBody: string;
  sha256Checksum: string;
  evidenceObjectId: string | null;
  storageKey: string | null;
  createdAt: Date | string;
}

const REPORT_TYPES = [
  "EXECUTIVE_POSTURE",
  "SECURITY_COMPLIANCE",
  "AI_WORKFORCE_EVALUATION",
  "ENGINEERING_DELIVERY",
] as const;

const CLASSIFICATIONS = [
  "INTERNAL",
  "CONFIDENTIAL",
  "CLIENT_SECURITY_EVIDENCE",
] as const;

function classificationTone(
  c: string
): "emerald" | "blue" | "amber" | "rose" | "neutral" {
  if (c === "CLIENT_SECURITY_EVIDENCE") return "rose";
  if (c === "CONFIDENTIAL") return "amber";
  return "blue";
}

function reportTypeTone(
  t: string
): "emerald" | "blue" | "amber" | "rose" | "neutral" {
  if (t === "EXECUTIVE_POSTURE") return "emerald";
  if (t === "SECURITY_COMPLIANCE") return "rose";
  if (t === "AI_WORKFORCE_EVALUATION") return "blue";
  return "neutral";
}

export function ReportsManager({
  initialReports,
  canGenerate,
  canExport,
}: {
  initialReports: ReportRow[];
  canGenerate: boolean;
  canExport: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [reportCode, setReportCode] = useState("");
  const [title, setTitle] = useState("");
  const [reportType, setReportType] =
    useState<(typeof REPORT_TYPES)[number]>("EXECUTIVE_POSTURE");
  const [classification, setClassification] =
    useState<(typeof CLASSIFICATIONS)[number]>("CONFIDENTIAL");
  const [uploadToPrivateStorage, setUploadToPrivateStorage] = useState(false);

  const [selectedReportId, setSelectedReportId] = useState<string | null>(
    initialReports[0]?.id ?? null
  );
  const [presignedUrlMap, setPresignedUrlMap] = useState<
    Record<string, { url: string; expiresAt: string }>
  >({});

  const selectedReport =
    initialReports.find((r) => r.id === selectedReportId) ??
    initialReports[0] ??
    null;

  async function handleGenerateReport(e: FormEvent) {
    e.preventDefault();
    setBusy("generate");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportCode: reportCode.trim()
            ? reportCode.trim().toUpperCase()
            : undefined,
          title: title.trim(),
          reportType,
          classification,
          uploadToPrivateStorage,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        report?: { id: string; reportCode: string; sha256Checksum: string };
      };
      if (!res.ok) {
        setError(json.error ?? "Failed to compile posture report.");
        return;
      }
      setReportCode("");
      setTitle("");
      if (json.report) {
        setSelectedReportId(json.report.id);
        setNotice(
          `Compiled immutable report ${json.report.reportCode} (SHA-256 ${json.report.sha256Checksum.slice(0, 12)}…).`
        );
      }
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function handleAuditedExport(
    report: ReportRow,
    format: "markdown" | "json" | "vault"
  ) {
    setBusy(`export:${report.id}:${format}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/reports/${report.id}/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ttlSeconds: 300 }),
      });
      const json = (await res.json()) as {
        error?: string;
        presignedDownloadUrl?: string | null;
        expiresAt?: string | null;
      };
      if (!res.ok) {
        setError(json.error ?? "Failed to authorize report export.");
        return;
      }

      if (format === "vault") {
        if (!json.presignedDownloadUrl) {
          setError(
            "This report snapshot was persisted in PostgreSQL only (no S3 vault artifact attached)."
          );
          return;
        }
        setPresignedUrlMap((prev) => ({
          ...prev,
          [report.id]: {
            url: json.presignedDownloadUrl!,
            expiresAt: json.expiresAt ?? "300s",
          },
        }));
        setNotice(
          `Issued audited 300s presigned download URL for ${report.reportCode}.`
        );
        return;
      }

      const content =
        format === "markdown"
          ? report.markdownBody
          : JSON.stringify(
              {
                reportCode: report.reportCode,
                title: report.title,
                reportType: report.reportType,
                classification: report.classification,
                sha256Checksum: report.sha256Checksum,
                createdAt: report.createdAt,
                metricsSnapshot: report.metricsSnapshot,
              },
              null,
              2
            );
      const blob = new Blob([content], {
        type: format === "markdown" ? "text/markdown" : "application/json",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${report.reportCode.toLowerCase()}.${format === "markdown" ? "md" : "json"}`;
      anchor.click();
      URL.revokeObjectURL(url);
      setNotice(
        `Exported ${report.reportCode} (${format.toUpperCase()}) with immutable audit receipt.`
      );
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
        <div className="rounded-lg border border-[#00D9A0]/40 bg-[#00D9A0]/10 p-3 text-xs text-[#E8EDF2]">
          {notice}
        </div>
      )}

      {canGenerate && (
        <Panel
          title="Compile Immutable Posture Snapshot"
          subtitle="Aggregates live database telemetry across governance, security findings, AI workforce evaluations, and engineering releases into an append-only SHA-256 report."
        >
          <form
            onSubmit={handleGenerateReport}
            className="grid gap-3 md:grid-cols-4"
          >
            <div>
              <label className="mb-1 block text-xs text-slate-300">
                Report Title
              </label>
              <input
                required
                minLength={4}
                maxLength={180}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Q4 Enterprise Security & AI Governance Review"
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-xs text-[#E8EDF2] focus:border-[#00D9A0] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-300">
                Report Type
              </label>
              <select
                value={reportType}
                onChange={(e) =>
                  setReportType(
                    e.target.value as (typeof REPORT_TYPES)[number]
                  )
                }
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-xs text-[#E8EDF2] focus:border-[#00D9A0] focus:outline-none"
              >
                {REPORT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-300">
                Classification
              </label>
              <select
                value={classification}
                onChange={(e) =>
                  setClassification(
                    e.target.value as (typeof CLASSIFICATIONS)[number]
                  )
                }
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-xs text-[#E8EDF2] focus:border-[#00D9A0] focus:outline-none"
              >
                {CLASSIFICATIONS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-300">
                Custom Report Code (optional)
              </label>
              <input
                value={reportCode}
                onChange={(e) => setReportCode(e.target.value)}
                placeholder="Auto-generated if blank"
                pattern="^[A-Za-z0-9-]{3,48}$"
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 font-mono text-xs uppercase text-[#E8EDF2] focus:border-[#00D9A0] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 md:col-span-4">
              <label className="inline-flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={uploadToPrivateStorage}
                  onChange={(e) => setUploadToPrivateStorage(e.target.checked)}
                  className="rounded border-[#26313D] bg-[#080B10]"
                />
                <span>
                  Also upload AES-256 encrypted JSON bundle to Private S3/R2
                  Evidence Vault
                </span>
              </label>

              <button
                type="submit"
                disabled={busy === "generate"}
                className="rounded-lg bg-[#00D9A0] px-4 py-2 text-xs font-semibold text-[#080B10] transition hover:bg-[#00D9A0]/90 disabled:opacity-50"
              >
                {busy === "generate"
                  ? "Compiling Live Telemetry…"
                  : "Compile Immutable Snapshot"}
              </button>
            </div>
          </form>
        </Panel>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <Panel
            title={`Generated Reports Ledger (${initialReports.length})`}
            subtitle="Append-only PostgreSQL snapshots (UPDATE & DELETE revoked at role level)."
          >
            {initialReports.length === 0 ? (
              <EmptyState
                title="No posture reports compiled yet"
                description="Generate an executive, security compliance, AI evaluation, or engineering delivery snapshot above."
              />
            ) : (
              <div className="space-y-2.5">
                {initialReports.map((rpt) => {
                  const isSelected = selectedReport?.id === rpt.id;
                  return (
                    <div
                      key={rpt.id}
                      onClick={() => setSelectedReportId(rpt.id)}
                      onKeyDown={(ev) => {
                        if (ev.key === "Enter" || ev.key === " ") {
                          setSelectedReportId(rpt.id);
                        }
                      }}
                      role="button"
                      tabIndex={0}
                      className={`cursor-pointer rounded-lg border p-3.5 transition ${
                        isSelected
                          ? "border-[#00D9A0]/60 bg-[#080B10]"
                          : "border-[#26313D] bg-[#080B10]/60 hover:border-[#38BDF8]/40"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-[#00D9A0]">
                          {rpt.reportCode}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Badge tone={reportTypeTone(rpt.reportType)}>
                            {rpt.reportType}
                          </Badge>
                          <Badge tone={classificationTone(rpt.classification)}>
                            {rpt.classification}
                          </Badge>
                        </div>
                      </div>
                      <p className="mt-1.5 text-xs font-medium text-[#E8EDF2]">
                        {rpt.title}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-slate-400">
                        <span>SHA-256: {rpt.sha256Checksum.slice(0, 16)}…</span>
                        <span>
                          {new Date(rpt.createdAt).toISOString().slice(0, 16)}Z
                        </span>
                      </div>
                      {rpt.storageKey && (
                        <p className="mt-1 truncate font-mono text-[10px] text-[#38BDF8]">
                          Vault: {rpt.storageKey}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>
        </div>

        <div className="lg:col-span-7">
          <Panel
            title={
              selectedReport
                ? `${selectedReport.reportCode} · Snapshot Inspector`
                : "Snapshot Inspector"
            }
            subtitle={
              selectedReport
                ? `SHA-256 Integrity Digest: ${selectedReport.sha256Checksum}`
                : "Select a report from the ledger to inspect compiled metrics and export artifacts."
            }
            action={
              selectedReport && canExport ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      handleAuditedExport(selectedReport, "markdown")
                    }
                    className="rounded-md border border-[#26313D] bg-[#080B10] px-2.5 py-1.5 font-mono text-[11px] text-[#E8EDF2] hover:border-[#00D9A0]/60 disabled:opacity-50"
                  >
                    Export .MD
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => handleAuditedExport(selectedReport, "json")}
                    className="rounded-md border border-[#26313D] bg-[#080B10] px-2.5 py-1.5 font-mono text-[11px] text-[#38BDF8] hover:border-[#38BDF8]/60 disabled:opacity-50"
                  >
                    Export .JSON
                  </button>
                  {selectedReport.storageKey && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() =>
                        handleAuditedExport(selectedReport, "vault")
                      }
                      className="rounded-md border border-[#00D9A0]/40 bg-[#00D9A0]/10 px-2.5 py-1.5 font-mono text-[11px] text-[#00D9A0] hover:bg-[#00D9A0]/20 disabled:opacity-50"
                    >
                      Presign S3 Vault (300s)
                    </button>
                  )}
                </div>
              ) : undefined
            }
          >
            {!selectedReport ? (
              <EmptyState
                title="No report selected"
                description="Compile or select a report snapshot to review live tenant posture."
              />
            ) : (
              <div className="space-y-4">
                {presignedUrlMap[selectedReport.id] && (
                  <div className="rounded-lg border border-[#38BDF8]/40 bg-[#38BDF8]/10 p-3 text-xs">
                    <p className="font-semibold text-[#38BDF8]">
                      Short-Lived Private Evidence URL Issued (Expires:{" "}
                      {presignedUrlMap[selectedReport.id]!.expiresAt})
                    </p>
                    <a
                      href={presignedUrlMap[selectedReport.id]!.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-block font-mono text-[11px] text-[#E8EDF2] underline"
                    >
                      Download Encrypted Vault Bundle
                    </a>
                  </div>
                )}

                <pre className="max-h-[520px] overflow-auto whitespace-pre-wrap rounded-lg border border-[#26313D] bg-[#080B10] p-4 font-mono text-xs leading-relaxed text-slate-200">
                  {selectedReport.markdownBody}
                </pre>
              </div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
