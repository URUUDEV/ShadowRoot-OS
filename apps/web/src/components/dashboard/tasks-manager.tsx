"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Badge, EmptyState, Panel } from "@/components/ui/primitives";

const STATUS_OPTIONS = [
  "BACKLOG",
  "TODO",
  "IN_PROGRESS",
  "BLOCKED",
  "IN_REVIEW",
  "COMPLETED",
  "CANCELLED",
] as const;

interface TaskRow {
  id: string;
  taskKey: string;
  title: string;
  departmentCode: string | null;
  status: (typeof STATUS_OPTIONS)[number];
  priority: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  assignedAgentId: string | null;
  requiresApproval: boolean;
}

interface DepartmentOption {
  id: string;
  code: string;
  name: string;
}

interface AgentOption {
  id: string;
  agentId: string;
  name: string;
  autonomyLevel: string;
}

export function TasksManager({
  initialTasks,
  departments,
  agents,
  canWrite,
}: {
  initialTasks: TaskRow[];
  departments: DepartmentOption[];
  agents: AgentOption[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const [taskKey, setTaskKey] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [departmentId, setDepartmentId] = useState(departments[0]?.id ?? "");
  const [assigneeAgentUuid, setAssigneeAgentUuid] = useState("");
  const [priority, setPriority] = useState<TaskRow["priority"]>("MEDIUM");
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taskKey: taskKey.trim().toUpperCase(),
          title: title.trim(),
          description: description.trim() || undefined,
          departmentId: departmentId || undefined,
          assigneeAgentUuid: assigneeAgentUuid || undefined,
          priority,
          requiresApproval,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to create task.");
        return;
      }
      setTaskKey("");
      setTitle("");
      setDescription("");
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStatusChange(taskId: string, status: string) {
    setError(null);
    const res = await fetch(`/api/v1/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(json.error ?? "Failed to update task status.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="lg:col-span-2">
        <Panel
          title="Task Ledger"
          subtitle="All transitions emit append-only task_events and audit_logs."
        >
          {error && (
            <div className="mb-4 rounded border border-rose-500/40 bg-rose-950/50 p-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}
          {initialTasks.length === 0 ? (
            <EmptyState
              title="No tasks tracked"
              description="Create a task (e.g., TSK-101) to track engineering or security work."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="pb-3 font-medium">Key</th>
                    <th className="pb-3 font-medium">Title & Scope</th>
                    <th className="pb-3 font-medium">Priority</th>
                    <th className="pb-3 font-medium">Gate</th>
                    <th className="pb-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {initialTasks.map((task) => (
                    <tr key={task.id}>
                      <td className="py-3 font-mono text-[#38BDF8]">
                        {task.taskKey}
                      </td>
                      <td className="py-3">
                        <p className="font-medium text-slate-100">{task.title}</p>
                        <p className="text-[11px] text-slate-400">
                          {task.departmentCode ?? "General"}
                          {task.assignedAgentId
                            ? ` · Agent ${task.assignedAgentId}`
                            : ""}
                        </p>
                      </td>
                      <td className="py-3">
                        <Badge
                          tone={
                            task.priority === "CRITICAL"
                              ? "rose"
                              : task.priority === "HIGH"
                                ? "amber"
                                : "neutral"
                          }
                        >
                          {task.priority}
                        </Badge>
                      </td>
                      <td className="py-3">
                        {task.requiresApproval ? (
                          <Badge tone="amber">Approval</Badge>
                        ) : (
                          <span className="text-slate-500">Standard</span>
                        )}
                      </td>
                      <td className="py-3">
                        {canWrite ? (
                          <select
                            aria-label={`Status for ${task.taskKey}`}
                            value={task.status}
                            onChange={(e) =>
                              void handleStatusChange(task.id, e.target.value)
                            }
                            className="rounded border border-slate-700 bg-[#070b12] px-2 py-1 text-[11px] text-slate-100"
                          >
                            {STATUS_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <Badge tone="blue">{task.status}</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      {canWrite && (
        <Panel
          title="Create Task"
          subtitle="Critical tasks automatically create an approval gate."
        >
          <form onSubmit={(e) => void handleCreate(e)} className="space-y-3">
            <div>
              <label
                htmlFor="task-key"
                className="mb-1 block text-xs text-slate-300"
              >
                Task Key
              </label>
              <input
                id="task-key"
                required
                placeholder="TSK-101"
                value={taskKey}
                onChange={(e) => setTaskKey(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#070b12] px-3 py-2 font-mono text-xs text-slate-100"
              />
            </div>
            <div>
              <label
                htmlFor="task-title"
                className="mb-1 block text-xs text-slate-300"
              >
                Title
              </label>
              <input
                id="task-title"
                required
                placeholder="Review IAM privilege boundaries"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#070b12] px-3 py-2 text-xs text-slate-100"
              />
            </div>
            <div>
              <label
                htmlFor="task-dept"
                className="mb-1 block text-xs text-slate-300"
              >
                Department
              </label>
              <select
                id="task-dept"
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#070b12] px-3 py-2 text-xs text-slate-100"
              >
                <option value="">Unscoped</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="task-agent"
                className="mb-1 block text-xs text-slate-300"
              >
                Assigned Agent (Registry Only)
              </label>
              <select
                id="task-agent"
                value={assigneeAgentUuid}
                onChange={(e) => setAssigneeAgentUuid(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#070b12] px-3 py-2 text-xs text-slate-100"
              >
                <option value="">Unassigned</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.agentId} ({a.autonomyLevel})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="task-priority"
                className="mb-1 block text-xs text-slate-300"
              >
                Priority
              </label>
              <select
                id="task-priority"
                value={priority}
                onChange={(e) =>
                  setPriority(e.target.value as TaskRow["priority"])
                }
                className="w-full rounded-lg border border-slate-700 bg-[#070b12] px-3 py-2 text-xs text-slate-100"
              >
                <option value="LOW">LOW</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="HIGH">HIGH</option>
                <option value="CRITICAL">CRITICAL (Requires Approval)</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={requiresApproval}
                onChange={(e) => setRequiresApproval(e.target.checked)}
                className="rounded border-slate-700 bg-[#070b12]"
              />
              Require explicit human approval before completion
            </label>
            <textarea
              aria-label="Task description"
              rows={2}
              placeholder="Optional scope or acceptance criteria..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#070b12] px-3 py-2 text-xs text-slate-100"
            />
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-[#00D9A0] px-4 py-2 text-xs font-semibold text-[#080B10] hover:bg-[#00D9A0]/90 disabled:opacity-50"
            >
              {submitting ? "Creating..." : "Create Task"}
            </button>
          </form>
        </Panel>
      )}
    </div>
  );
}
