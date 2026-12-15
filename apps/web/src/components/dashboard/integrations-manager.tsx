"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  Badge,
  EmptyState,
  Panel,
  StatusIndicator,
} from "@/components/ui/primitives";

interface IntegrationRow {
  id: string;
  integrationKey: string;
  name: string;
  category: string;
  provider: string;
  endpointUrl: string | null;
  secretEnvKey: string | null;
  keyVersionLabel: string | null;
  zeroDataRetention: boolean;
  allowSecurityEvidence: boolean;
  status: string;
  lastVerifiedAt: Date | string | null;
  updatedAt: Date | string;
  secretConfiguredInRuntime: boolean | null;
}

const CATEGORIES = [
  "WEBSITE_INTAKE",
  "AI_MODEL_GATEWAY",
  "SOURCE_CONTROL",
  "SIEM_TELEMETRY",
  "CLOUD_POSTURE",
  "OBJECT_STORAGE",
] as const;

const STATUSES = ["ACTIVE", "CONFIGURED", "DISABLED", "DEGRADED"] as const;

function statusTone(
  status: string
): "emerald" | "blue" | "amber" | "rose" | "neutral" {
  if (status === "ACTIVE") return "emerald";
  if (status === "CONFIGURED") return "blue";
  if (status === "DEGRADED") return "amber";
  return "rose";
}

export function IntegrationsManager({
  initialIntegrations,
  canManage,
  sessionAal,
  mfaRequiredForPrivileged,
  allowExternalAiSecurityData,
}: {
  initialIntegrations: IntegrationRow[];
  canManage: boolean;
  sessionAal: "aal1" | "aal2";
  mfaRequiredForPrivileged: boolean;
  allowExternalAiSecurityData: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [integrationKey, setIntegrationKey] = useState("");
  const [name, setName] = useState("");
  const [category, setCategory] =
    useState<(typeof CATEGORIES)[number]>("SIEM_TELEMETRY");
  const [provider, setProvider] = useState("");
  const [endpointUrl, setEndpointUrl] = useState("");
  const [secretEnvKey, setSecretEnvKey] = useState("");
  const [keyVersionLabel, setKeyVersionLabel] = useState("v1");
  const [zeroDataRetention, setZeroDataRetention] = useState(true);
  const [allowSecurityEvidence, setAllowSecurityEvidence] = useState(false);
  const [status, setStatus] =
    useState<(typeof STATUSES)[number]>("CONFIGURED");

  const requiresStepUp =
    canManage && mfaRequiredForPrivileged && sessionAal !== "aal2";

  async function handleRegisterIntegration(e: FormEvent) {
    e.preventDefault();
    setBusy("register");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/integrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          integrationKey: integrationKey.trim().toUpperCase(),
          name: name.trim(),
          category,
          provider: provider.trim(),
          endpointUrl: endpointUrl.trim() || undefined,
          secretEnvKey: secretEnvKey.trim()
            ? secretEnvKey.trim().toUpperCase()
            : undefined,
          keyVersionLabel: keyVersionLabel.trim() || undefined,
          zeroDataRetention,
          allowSecurityEvidence,
          status,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        integration?: { integrationKey: string };
      };
      if (!res.ok) {
        setError(json.error ?? "Failed to configure connector.");
        return;
      }
      setIntegrationKey("");
      setName("");
      setProvider("");
      setEndpointUrl("");
      setSecretEnvKey("");
      setNotice(
        `Connector ${json.integration?.integrationKey ?? ""} saved with zero raw secrets persisted.`
      );
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function handleStatusChange(
    integrationId: string,
    nextStatus: (typeof STATUSES)[number],
    markVerified = false
  ) {
    setBusy(`${integrationId}:${nextStatus}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/integrations/${integrationId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus, markVerified }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to update connector state.");
        return;
      }
      setNotice(`Connector status updated to ${nextStatus}.`);
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-[#26313D] bg-[#121820] p-4">
          <p className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
            Secret Storage Boundary
          </p>
          <p className="mt-1 font-heading text-sm font-semibold text-[#E8EDF2]">
            Env-Reference Only (Zero DB Secrets)
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Database enforces <code className="text-[#00D9A0]">^[A-Z][A-Z0-9_]+$</code>{" "}
            key identifiers; secret values remain strictly in server runtime.
          </p>
        </div>

        <div className="rounded-xl border border-[#26313D] bg-[#121820] p-4">
          <p className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
            External AI Security Data Policy
          </p>
          <p className="mt-1 font-heading text-sm font-semibold text-[#E8EDF2]">
            {allowExternalAiSecurityData
              ? "Permitted With ZDR Only"
              : "Strictly Blocked (Fail-Closed)"}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            AI Model Gateway connectors cannot accept client security evidence
            unless ZDR and tenant policy both authorize it.
          </p>
        </div>

        <div className="rounded-xl border border-[#26313D] bg-[#121820] p-4">
          <p className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
            Connector Mutation Assurance
          </p>
          <div className="mt-1.5 flex items-center gap-2">
            <StatusIndicator
              label={
                sessionAal === "aal2"
                  ? "AAL2 MFA Verified"
                  : "AAL1 Session (Step-Up Required)"
              }
              tone={sessionAal === "aal2" ? "emerald" : "amber"}
            />
          </div>
          {requiresStepUp && (
            <p className="mt-1.5 text-xs text-amber-300">
              Complete TOTP verification in{" "}
              <Link
                href="/dashboard/administration"
                className="underline hover:text-[#E8EDF2]"
              >
                Administration
              </Link>{" "}
              before mutating connectors.
            </p>
          )}
        </div>
      </div>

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

      {canManage && (
        <Panel
          title="Register or Update Governed Connector"
          subtitle="Requires AAL2 MFA when privileged MFA enforcement is enabled. Provide only the uppercase runtime environment variable name for credentials."
        >
          <form
            onSubmit={handleRegisterIntegration}
            className="grid gap-3 md:grid-cols-3"
          >
            <div>
              <label className="mb-1 block text-xs text-slate-300">
                Connector Key
              </label>
              <input
                required
                value={integrationKey}
                onChange={(e) => setIntegrationKey(e.target.value)}
                placeholder="GITHUB-ENTERPRISE"
                pattern="^[A-Za-z0-9-]{3,64}$"
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 font-mono text-xs uppercase text-[#E8EDF2] focus:border-[#00D9A0] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-300">
                Display Name
              </label>
              <input
                required
                minLength={2}
                maxLength={140}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="GitHub Source Control Webhook"
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-xs text-[#E8EDF2] focus:border-[#00D9A0] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-300">
                Category
              </label>
              <select
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as (typeof CATEGORIES)[number])
                }
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-xs text-[#E8EDF2] focus:border-[#00D9A0] focus:outline-none"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-300">
                Provider
              </label>
              <input
                required
                minLength={2}
                maxLength={80}
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                placeholder="GitHub / Anthropic / Cloudflare R2"
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-xs text-[#E8EDF2] focus:border-[#00D9A0] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-300">
                HTTPS Endpoint URL (optional)
              </label>
              <input
                type="url"
                value={endpointUrl}
                onChange={(e) => setEndpointUrl(e.target.value)}
                placeholder="https://api.github.com"
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 font-mono text-xs text-[#E8EDF2] focus:border-[#00D9A0] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-300">
                Runtime Secret Env Var Name (never raw value)
              </label>
              <input
                value={secretEnvKey}
                onChange={(e) => setSecretEnvKey(e.target.value)}
                placeholder="WEBSITE_INTAKE_SECRET"
                pattern="^[A-Za-z][A-Za-z0-9_]{2,80}$"
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 font-mono text-xs uppercase text-[#E8EDF2] focus:border-[#00D9A0] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-300">
                Key Version Label
              </label>
              <input
                value={keyVersionLabel}
                onChange={(e) => setKeyVersionLabel(e.target.value)}
                placeholder="2026-Q4-v1"
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 font-mono text-xs text-[#E8EDF2] focus:border-[#00D9A0] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-300">
                Initial Status
              </label>
              <select
                value={status}
                onChange={(e) =>
                  setStatus(e.target.value as (typeof STATUSES)[number])
                }
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-xs text-[#E8EDF2] focus:border-[#00D9A0] focus:outline-none"
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col justify-center gap-1.5 pt-3">
              <label className="inline-flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={zeroDataRetention}
                  onChange={(e) => setZeroDataRetention(e.target.checked)}
                />
                <span>Zero-Data-Retention (ZDR) Verified</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={allowSecurityEvidence}
                  onChange={(e) => setAllowSecurityEvidence(e.target.checked)}
                />
                <span>Permit Security Evidence Routing</span>
              </label>
            </div>

            <div className="flex justify-end md:col-span-3">
              <button
                type="submit"
                disabled={busy === "register"}
                className="rounded-lg bg-[#00D9A0] px-4 py-2 text-xs font-semibold text-[#080B10] transition hover:bg-[#00D9A0]/90 disabled:opacity-50"
              >
                {busy === "register"
                  ? "Saving Connector…"
                  : "Save Governed Connector"}
              </button>
            </div>
          </form>
        </Panel>
      )}

      <Panel
        title={`Configured Tenant Connectors (${initialIntegrations.length})`}
        subtitle="Live runtime secret-presence verification without exposing credential values."
      >
        {initialIntegrations.length === 0 ? (
          <EmptyState
            title="No external connectors registered"
            description="Register website intake, AI model gateway, source control, or private storage connectors above."
          />
        ) : (
          <div className="space-y-3">
            {initialIntegrations.map((item) => (
              <div
                key={item.id}
                className="rounded-lg border border-[#26313D] bg-[#080B10] p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[#00D9A0]">
                        {item.integrationKey}
                      </span>
                      <span className="text-sm font-semibold text-[#E8EDF2]">
                        {item.name}
                      </span>
                      <Badge tone={statusTone(item.status)}>
                        {item.status}
                      </Badge>
                      <Badge tone="neutral">{item.category}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      Provider: <strong className="text-slate-200">{item.provider}</strong>
                      {item.endpointUrl ? ` · ${item.endpointUrl}` : ""}
                      {item.keyVersionLabel
                        ? ` · Key Version: ${item.keyVersionLabel}`
                        : ""}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.secretEnvKey ? (
                      <Badge
                        tone={
                          item.secretConfiguredInRuntime ? "emerald" : "amber"
                        }
                      >
                        {item.secretEnvKey}:{" "}
                        {item.secretConfiguredInRuntime
                          ? "PRESENT IN RUNTIME"
                          : "MISSING IN ENV"}
                      </Badge>
                    ) : (
                      <Badge tone="neutral">NO SECRET BINDING</Badge>
                    )}
                    <Badge tone={item.zeroDataRetention ? "blue" : "neutral"}>
                      {item.zeroDataRetention ? "ZDR: ON" : "ZDR: OFF"}
                    </Badge>
                    <Badge
                      tone={item.allowSecurityEvidence ? "rose" : "neutral"}
                    >
                      {item.allowSecurityEvidence
                        ? "EVIDENCE: PERMITTED"
                        : "EVIDENCE: BLOCKED"}
                    </Badge>
                  </div>
                </div>

                {canManage && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#26313D] pt-3">
                    <span className="font-mono text-[11px] text-slate-400">
                      {item.lastVerifiedAt
                        ? `Last verified: ${new Date(item.lastVerifiedAt).toISOString().slice(0, 16)}Z`
                        : "Verification timestamp not yet recorded"}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {item.status !== "ACTIVE" && (
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() =>
                            handleStatusChange(item.id, "ACTIVE", true)
                          }
                          className="rounded-md border border-[#00D9A0]/40 bg-[#00D9A0]/10 px-2.5 py-1 font-mono text-[11px] text-[#00D9A0] hover:bg-[#00D9A0]/20 disabled:opacity-50"
                        >
                          Activate & Mark Verified
                        </button>
                      )}
                      {item.status !== "DISABLED" && (
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() =>
                            handleStatusChange(item.id, "DISABLED", false)
                          }
                          className="rounded-md border border-rose-500/40 bg-rose-950/40 px-2.5 py-1 font-mono text-[11px] text-rose-300 hover:bg-rose-950/70 disabled:opacity-50"
                        >
                          Disable Connector
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
