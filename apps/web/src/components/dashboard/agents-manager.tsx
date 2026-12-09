"use client";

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
  currentVersion: string;
  status: string;
  autonomyLevel: "L1" | "L2" | "L3" | "L4";
  isRuntimeEnabled: boolean;
}

interface DepartmentOption {
  id: string;
  code: string;
  name: string;
}

interface MemberOption {
  userId: string;
  email: string | null;
  fullName: string | null;
}

const AUTONOMY_DESCRIPTIONS: Record<AgentRow["autonomyLevel"], string> = {
  L1: "L1 · Observe and analyse",
  L2: "L2 · Prepare recommendations and changes",
  L3: "L3 · Execute explicitly permitted low-risk actions",
  L4: "L4 · Critical actions requiring explicit human approval",
};

export function AgentsManager({
  initialAgents,
  departments,
  members,
  currentUserId,
  canRegister,
}: {
  initialAgents: AgentRow[];
  departments: DepartmentOption[];
  members: MemberOption[];
  currentUserId: string;
  canRegister: boolean;
}) {
  const router = useRouter();
  const [agentId, setAgentId] = useState("");
  const [name, setName] = useState("");
  const [departmentId, setDepartmentId] = useState(departments[0]?.id ?? "");
  const [role, setRole] = useState("");
  const [supervisorUserId, setSupervisorUserId] = useState(currentUserId);
  const [autonomyLevel, setAutonomyLevel] =
    useState<AgentRow["autonomyLevel"]>("L1");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agentId: agentId.trim().toUpperCase(),
          name: name.trim(),
          departmentId,
          role: role.trim(),
          supervisorUserId,
          autonomyLevel,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to register agent.");
        return;
      }
      setAgentId("");
      setName("");
      setRole("");
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#38BDF8]/30 bg-[#121820] px-4 py-3 text-xs text-slate-200">
        <span>
          <strong className="text-[#38BDF8]">
            Sprint 1 Controlled Governance Mode:
          </strong>{" "}
          Agent registry, versioning, human permission grants, and evaluation
          scorecards are active. Live autonomous agent execution is locked by
          database constraint (<code>is_runtime_enabled = false</code>).
        </span>
        <StatusIndicator label="Execution Locked" tone="cyan" />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Panel
            title="AI Workforce Registry"
            subtitle="Every agent has an accountable human supervisor, versioned configuration, and bounded autonomy."
          >
            {initialAgents.length === 0 ? (
              <EmptyState
                title="No AI agents registered"
                description="Register an agent identity (e.g., AGT-SEC-001) assigned to a department and human supervisor."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="pb-3 font-medium">Agent ID</th>
                      <th className="pb-3 font-medium">Identity & Role</th>
                      <th className="pb-3 font-medium">Dept</th>
                      <th className="pb-3 font-medium">Autonomy</th>
                      <th className="pb-3 font-medium">Version</th>
                      <th className="pb-3 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {initialAgents.map((agent) => (
                      <tr key={agent.id}>
                        <td className="py-3 font-mono text-[#38BDF8]">
                          {agent.agentId}
                        </td>
                        <td className="py-3">
                          <div className="flex items-center gap-3">
                            <AgentGlyph
                              name={agent.name}
                              role={agent.role}
                              active={agent.isRuntimeEnabled}
                              size="sm"
                            />
                            <div>
                              <p className="font-medium text-[#E8EDF2]">
                                {agent.name}
                              </p>
                              <p className="text-slate-400">{agent.role}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 font-mono text-slate-300">
                          {agent.departmentCode ?? "—"}
                        </td>
                        <td className="py-3">
                          <Badge
                            tone={
                              agent.autonomyLevel === "L4"
                                ? "rose"
                                : agent.autonomyLevel === "L3"
                                  ? "amber"
                                  : "cyan"
                            }
                          >
                            {agent.autonomyLevel}
                          </Badge>
                        </td>
                        <td className="py-3 font-mono text-slate-300">
                          v{agent.currentVersion}
                        </td>
                        <td className="py-3">
                          <Badge tone="blue">{agent.status}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>

        {canRegister && (
          <Panel
            title="Register Agent Identity"
            subtitle="Agents cannot self-assign permissions."
          >
            {error && (
              <div className="mb-3 rounded border border-rose-500/40 bg-rose-950/50 p-2.5 text-xs text-rose-200">
                {error}
              </div>
            )}
            <form onSubmit={(e) => void handleRegister(e)} className="space-y-3">
              <div>
                <label
                  htmlFor="agent-id"
                  className="mb-1 block text-xs text-slate-300"
                >
                  Agent ID
                </label>
                <input
                  id="agent-id"
                  required
                  placeholder="AGT-SEC-001"
                  value={agentId}
                  onChange={(e) => setAgentId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#070b12] px-3 py-2 font-mono text-xs text-slate-100"
                />
              </div>
              <div>
                <label
                  htmlFor="agent-name"
                  className="mb-1 block text-xs text-slate-300"
                >
                  Display Name
                </label>
                <input
                  id="agent-name"
                  required
                  placeholder="Sentinel Triage Analyst"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#070b12] px-3 py-2 text-xs text-slate-100"
                />
              </div>
              <div>
                <label
                  htmlFor="agent-role"
                  className="mb-1 block text-xs text-slate-300"
                >
                  Specialist Role
                </label>
                <input
                  id="agent-role"
                  required
                  placeholder="Defensive Alert Triage"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#070b12] px-3 py-2 text-xs text-slate-100"
                />
              </div>
              <div>
                <label
                  htmlFor="agent-dept"
                  className="mb-1 block text-xs text-slate-300"
                >
                  Department
                </label>
                <select
                  id="agent-dept"
                  required
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#070b12] px-3 py-2 text-xs text-slate-100"
                >
                  <option value="">Select department...</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="agent-sup"
                  className="mb-1 block text-xs text-slate-300"
                >
                  Human Supervisor
                </label>
                <select
                  id="agent-sup"
                  required
                  value={supervisorUserId}
                  onChange={(e) => setSupervisorUserId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#070b12] px-3 py-2 text-xs text-slate-100"
                >
                  {members.length === 0 ? (
                    <option value={currentUserId}>Current Operator</option>
                  ) : (
                    members.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.fullName ?? m.email ?? m.userId}
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label
                  htmlFor="agent-autonomy"
                  className="mb-1 block text-xs text-slate-300"
                >
                  Autonomy Level
                </label>
                <select
                  id="agent-autonomy"
                  value={autonomyLevel}
                  onChange={(e) =>
                    setAutonomyLevel(e.target.value as AgentRow["autonomyLevel"])
                  }
                  className="w-full rounded-lg border border-slate-700 bg-[#070b12] px-3 py-2 text-xs text-slate-100"
                >
                  {(["L1", "L2", "L3", "L4"] as const).map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {AUTONOMY_DESCRIPTIONS[lvl]}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={submitting || departments.length === 0}
                className="w-full rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50"
              >
                {submitting ? "Registering..." : "Register Agent (Inactive)"}
              </button>
            </form>
          </Panel>
        )}
      </div>
    </div>
  );
}
