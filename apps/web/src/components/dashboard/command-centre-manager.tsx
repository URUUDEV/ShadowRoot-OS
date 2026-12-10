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
import { AgentGlyph } from "@/components/visuals/agent-glyph";

interface AgentRow {
  id: string;
  agentId: string;
  name: string;
  departmentCode: string | null;
  role: string;
  status: string;
  autonomyLevel: "L1" | "L2" | "L3" | "L4";
  isRuntimeEnabled: boolean;
}

interface WorkflowRunRow {
  id: string;
  correlationId: string;
  agentCode: string;
  agentName: string;
  requestedAction: string;
  autonomyLevel: string;
  dataClassification: string;
  inputRef: string;
  status: string;
  bullmqJobId: string | null;
  approvalRequestId: string | null;
  resultSummary: string | null;
  errorMessage: string | null;
}

interface TaskOption {
  id: string;
  taskKey: string;
  title: string;
}

interface ProjectOption {
  id: string;
  projectKey: string;
  name: string;
}

const SAFE_ACTIONS = [
  "OBSERVE_TELEMETRY",
  "SUMMARIZE_SECURITY_POSTURE",
  "PREPARE_REMEDIATION_PLAN",
  "DRAFT_PROJECT_BRIEF",
] as const;

const CRITICAL_ACTIONS = [
  "ROTATE_COMPROMISED_CREDENTIALS",
  "DEPLOY_PRODUCTION_CHANGE",
  "MODIFY_FIREWALL_RULE",
] as const;

const CLASSIFICATIONS = [
  "INTERNAL",
  "PUBLIC",
  "CONFIDENTIAL",
  "CLIENT_SECURITY_EVIDENCE",
  "RESTRICTED_PII",
] as const;

function runStatusTone(
  status: string
): "emerald" | "blue" | "amber" | "rose" | "neutral" {
  if (status === "COMPLETED") return "emerald";
  if (status === "QUEUED" || status === "RUNNING") return "blue";
  if (status === "AWAITING_HUMAN_APPROVAL") return "amber";
  if (status === "REJECTED" || status === "FAILED") return "rose";
  return "neutral";
}

export function CommandCentreManager({
  initialAgents,
  initialRuns,
  tasks,
  projects,
  canToggleRuntime,
  canDispatch,
  sessionAal,
}: {
  initialAgents: AgentRow[];
  initialRuns: WorkflowRunRow[];
  tasks: TaskOption[];
  projects: ProjectOption[];
  canToggleRuntime: boolean;
  canDispatch: boolean;
  sessionAal: "aal1" | "aal2";
}) {
  const router = useRouter();
  const [agentUuid, setAgentUuid] = useState(initialAgents[0]?.id ?? "");
  const [requestedAction, setRequestedAction] = useState<string>(
    SAFE_ACTIONS[0]
  );
  const [dataClassification, setDataClassification] =
    useState<(typeof CLASSIFICATIONS)[number]>("INTERNAL");
  const [inputRef, setInputRef] = useState("");
  const [taskId, setTaskId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleToggleRuntime(agent: AgentRow) {
    setBusyId(agent.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/agents/${agent.id}/runtime`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isRuntimeEnabled: !agent.isRuntimeEnabled }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to update agent runtime state.");
        return;
      }
      setNotice(
        `${agent.name} (${agent.autonomyLevel}) runtime ${
          !agent.isRuntimeEnabled ? "enabled" : "disabled"
        }.`
      );
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function handleDispatch(e: FormEvent) {
    e.preventDefault();
    setBusyId("dispatch");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/workflows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agentUuid,
          requestedAction,
          dataClassification,
          inputRef: inputRef.trim(),
          taskId: taskId || undefined,
          projectId: projectId || undefined,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        dispatchedToQueue?: boolean;
        run?: { status: string; correlationId: string };
      };
      if (!res.ok) {
        setError(json.error ?? "Failed to dispatch controlled workflow.");
        return;
      }
      setInputRef("");
      setNotice(
        json.run?.status === "AWAITING_HUMAN_APPROVAL"
          ? `Run ${json.run.correlationId.slice(0, 8)} parked at human approval gate.`
          : `Run ${json.run?.correlationId.slice(0, 8) ?? ""} queued via BullMQ (status: ${json.run?.status ?? "QUEUED"}).`
      );
      router.refresh();
    } finally {
      setBusyId(null);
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

      {/* AI Workforce Controlled Runtime Cards */}
      <Panel
        title="AI Workforce Runtime Controls"
        subtitle="Controlled autonomy gate: only L1/L2 agents may activate runtime execution (requires AAL2 MFA); L3/L4 always escalate to human approval."
      >
        {initialAgents.length === 0 ? (
          <EmptyState
            title="No agents registered"
            description="Register agents in AI Workforce before dispatching workflows."
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {initialAgents.map((agent) => {
              const supportsControlledRuntime =
                agent.autonomyLevel === "L1" || agent.autonomyLevel === "L2";
              return (
                <div
                  key={agent.id}
                  className="flex flex-col justify-between gap-3 rounded-lg border border-[#26313D] bg-[#080B10] p-4"
                >
                  <div className="flex items-start gap-3">
                    <AgentGlyph
                      name={agent.name}
                      role={agent.role}
                      active={agent.isRuntimeEnabled}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-heading text-sm font-semibold text-[#E8EDF2]">
                          {agent.name}
                        </span>
                        <Badge tone={supportsControlledRuntime ? "blue" : "rose"}>
                          {agent.autonomyLevel}
                        </Badge>
                      </div>
                      <p className="font-mono text-[11px] text-slate-400">
                        {agent.agentId} · {agent.departmentCode ?? "No Dept"}
                      </p>
                      <StatusIndicator
                        tone={agent.isRuntimeEnabled ? "emerald" : "amber"}
                        pulse={agent.isRuntimeEnabled}
                        label={
                          agent.isRuntimeEnabled
                            ? "Controlled Runtime Active"
                            : "Runtime Standby"
                        }
                      />
                    </div>
                  </div>

                  {canToggleRuntime && (
                    <button
                      type="button"
                      disabled={
                        busyId === agent.id ||
                        !supportsControlledRuntime ||
                        sessionAal !== "aal2"
                      }
                      onClick={() => void handleToggleRuntime(agent)}
                      className="rounded-lg border border-[#26313D] bg-[#121820] px-3 py-1.5 text-xs font-medium text-[#E8EDF2] transition-colors hover:border-[#38BDF8]/60 disabled:opacity-45"
                    >
                      {!supportsControlledRuntime
                        ? `${agent.autonomyLevel} Locked (Human Gate Only)`
                        : sessionAal !== "aal2"
                          ? "AAL2 MFA Required to Toggle"
                          : agent.isRuntimeEnabled
                            ? "Disable Controlled Runtime"
                            : "Enable Controlled Runtime"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      {/* Dispatch + Live Telemetry */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Panel
          title="Dispatch Controlled Workflow Run"
          subtitle="Routes safe L1/L2 jobs to BullMQ + LangGraph; forces critical/L4 actions into human approval"
        >
          {!canDispatch || initialAgents.length === 0 ? (
            <p className="text-xs text-slate-400">
              {initialAgents.length === 0
                ? "Register an agent first."
                : "Requires workflows:dispatch permission."}
            </p>
          ) : (
            <form
              onSubmit={(e) => void handleDispatch(e)}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="mb-1 block text-slate-300">Target Agent</label>
                <select
                  required
                  value={agentUuid}
                  onChange={(e) => setAgentUuid(e.target.value)}
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 text-[#E8EDF2]"
                >
                  {initialAgents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.agentId} · {a.autonomyLevel} ·{" "}
                      {a.isRuntimeEnabled ? "ON" : "OFF"})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-slate-300">
                  Allowlisted Action
                </label>
                <select
                  value={requestedAction}
                  onChange={(e) => setRequestedAction(e.target.value)}
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 font-mono text-[#E8EDF2]"
                >
                  <optgroup label="Controlled L1/L2 Actions">
                    {SAFE_ACTIONS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Critical Actions (Requires Human Approval)">
                    {CRITICAL_ACTIONS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-slate-300">
                  Data Classification Policy
                </label>
                <select
                  value={dataClassification}
                  onChange={(e) =>
                    setDataClassification(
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
                  Reference Target (Task Key / Storage Key — No Raw Secrets)
                </label>
                <input
                  required
                  value={inputRef}
                  onChange={(e) => setInputRef(e.target.value)}
                  placeholder="project:PRJ-CORE-01/posture-summary"
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 font-mono text-[#E8EDF2]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-slate-300">
                    Task (Optional)
                  </label>
                  <select
                    value={taskId}
                    onChange={(e) => setTaskId(e.target.value)}
                    className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2 py-2 text-[#E8EDF2]"
                  >
                    <option value="">None</option>
                    {tasks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.taskKey}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">
                    Project (Optional)
                  </label>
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
              <button
                type="submit"
                disabled={busyId === "dispatch"}
                className="w-full rounded-lg bg-[#00D9A0] px-4 py-2 text-xs font-semibold text-[#080B10] hover:bg-[#00D9A0]/90 disabled:opacity-50"
              >
                {busyId === "dispatch"
                  ? "Dispatching..."
                  : "Dispatch Controlled Run"}
              </button>
            </form>
          )}
        </Panel>

        <div className="lg:col-span-2">
          <Panel
            title="Live Workflow Telemetry Ledger"
            subtitle={`${initialRuns.length} recorded orchestration runs across BullMQ & LangGraph`}
          >
            {initialRuns.length === 0 ? (
              <EmptyState
                title="No workflow runs recorded yet"
                description="Enable an L1/L2 agent above and dispatch an allowlisted action to see live execution state."
              />
            ) : (
              <div className="space-y-3">
                {initialRuns.map((run) => (
                  <div
                    key={run.id}
                    className="rounded-lg border border-[#26313D] bg-[#080B10] p-4 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={runStatusTone(run.status)}>
                          {run.status}
                        </Badge>
                        <span className="font-semibold text-[#E8EDF2]">
                          {run.agentName} ({run.agentCode})
                        </span>
                        <Badge tone="neutral">{run.autonomyLevel}</Badge>
                        <Badge tone="amber">{run.dataClassification}</Badge>
                      </div>
                      <span className="font-mono text-[11px] text-slate-400">
                        {run.requestedAction}
                      </span>
                    </div>
                    <p className="mt-2 font-mono text-[11px] text-slate-400">
                      Ref: {run.inputRef} · Corr:{" "}
                      {run.correlationId.slice(0, 8)}
                      {run.bullmqJobId ? ` · BullMQ Job ${run.bullmqJobId}` : ""}
                    </p>
                    {run.resultSummary && (
                      <p className="mt-2 rounded border border-[#26313D] bg-[#121820] p-2.5 text-slate-200">
                        {run.resultSummary}
                      </p>
                    )}
                    {run.errorMessage && (
                      <p className="mt-2 rounded border border-rose-500/40 bg-rose-950/30 p-2 text-rose-200">
                        {run.errorMessage}
                      </p>
                    )}
                    {run.status === "AWAITING_HUMAN_APPROVAL" && (
                      <div className="mt-2">
                        <Link
                          href="/dashboard/approvals"
                          className="text-[11px] font-medium text-[#38BDF8] underline hover:text-[#38BDF8]/80"
                        >
                          Review Pending AAL2 Approval Request →
                        </Link>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
