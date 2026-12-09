"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge, EmptyState, Panel } from "@/components/ui/primitives";

interface ApprovalRow {
  id: string;
  workflowRunId: string;
  actionType: string;
  riskLevel: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  status: "PENDING" | "APPROVED" | "REJECTED" | "EXPIRED";
  requestedByAgent: string;
  reason: string | null;
  createdAt: Date | string;
}

export function ApprovalsManager({
  initialApprovals,
  canDecide,
}: {
  initialApprovals: ApprovalRow[];
  canDecide: boolean;
}) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(approvalId: string, decision: "APPROVED" | "REJECTED") {
    setBusyId(approvalId);
    setError(null);
    try {
      const res = await fetch(`/api/v1/approvals/${approvalId}/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          decisionNote: `${decision} via control plane`,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to record decision.");
        return;
      }
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Panel
      title="Human Approval Queue"
      subtitle="Privileged decisions require verified AAL2 MFA assurance when tenant MFA enforcement is active."
    >
      {error && (
        <div className="mb-4 rounded border border-rose-500/40 bg-rose-950/50 p-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {initialApprovals.length === 0 ? (
        <EmptyState
          title="No approval requests"
          description="Critical tasks and L4 agent requests appear here prior to execution."
        />
      ) : (
        <div className="space-y-3">
          {initialApprovals.map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#070b12] p-4 text-xs"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold text-[#38BDF8]">
                    {item.actionType}
                  </span>
                  <Badge
                    tone={item.riskLevel === "CRITICAL" ? "rose" : "amber"}
                  >
                    {item.riskLevel}
                  </Badge>
                  <Badge
                    tone={
                      item.status === "APPROVED"
                        ? "emerald"
                        : item.status === "REJECTED"
                          ? "rose"
                          : "blue"
                    }
                  >
                    {item.status}
                  </Badge>
                </div>
                <p className="mt-1 text-slate-300">
                  {item.reason ?? `Workflow ${item.workflowRunId}`}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Requested by: {item.requestedByAgent}
                </p>
              </div>

              {canDecide && item.status === "PENDING" && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => void decide(item.id, "APPROVED")}
                    className="rounded-lg bg-[#00D9A0] px-3 py-1.5 text-xs font-semibold text-[#080B10] hover:bg-[#00D9A0]/90 disabled:opacity-50"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => void decide(item.id, "REJECTED")}
                    className="rounded-lg border border-rose-500/50 bg-rose-950/50 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-900/50 disabled:opacity-50"
                  >
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}
