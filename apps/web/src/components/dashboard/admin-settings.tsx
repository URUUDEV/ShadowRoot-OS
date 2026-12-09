"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge, Panel } from "@/components/ui/primitives";

export function TenantSecurityControls({
  initialMfaRequired,
  initialAllowExternalAi,
  canManage,
}: {
  initialMfaRequired: boolean;
  initialAllowExternalAi: boolean;
  canManage: boolean;
}) {
  const router = useRouter();
  const [mfaRequired, setMfaRequired] = useState(initialMfaRequired);
  const [allowExternalAi, setAllowExternalAi] = useState(
    initialAllowExternalAi
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function savePolicy() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/tenants/current", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mfaRequiredForPrivileged: mfaRequired,
          allowExternalAiSecurityData: allowExternalAi,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to update tenant policy.");
        return;
      }
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel
      title="Tenant Security & AI Privacy Policy"
      subtitle="Privileged policy changes require AAL2 MFA verification."
    >
      {error && (
        <div className="mb-3 rounded border border-rose-500/40 bg-rose-950/50 p-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}
      <div className="space-y-3 text-xs">
        <label className="flex items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#070b12] p-3">
          <div>
            <p className="font-medium text-slate-100">
              Require MFA (AAL2) for Privileged Actions
            </p>
            <p className="text-slate-400">
              Blocks role mutations, agent permission grants, and approvals
              without TOTP AAL2.
            </p>
          </div>
          <input
            type="checkbox"
            disabled={!canManage}
            checked={mfaRequired}
            onChange={(e) => setMfaRequired(e.target.checked)}
          />
        </label>

        <label className="flex items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#070b12] p-3">
          <div>
            <p className="font-medium text-slate-100">
              Allow External AI Processing of Client Security Evidence
            </p>
            <p className="text-slate-400">
              Default false. External providers also require explicit allowlist
              and zero-data-retention guarantees.
            </p>
          </div>
          <input
            type="checkbox"
            disabled={!canManage}
            checked={allowExternalAi}
            onChange={(e) => setAllowExternalAi(e.target.checked)}
          />
        </label>

        {canManage ? (
          <button
            type="button"
            disabled={saving}
            onClick={() => void savePolicy()}
            className="rounded-lg bg-[#00D9A0] px-4 py-2 text-xs font-semibold text-[#080B10] hover:bg-[#00D9A0]/90 disabled:opacity-50"
          >
            {saving ? "Saving Policy..." : "Save Security Policy"}
          </button>
        ) : (
          <Badge tone="neutral">Read-only (owner/admin required)</Badge>
        )}
      </div>
    </Panel>
  );
}
