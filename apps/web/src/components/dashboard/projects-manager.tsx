"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Badge, EmptyState, Panel } from "@/components/ui/primitives";

interface ProjectRow {
  id: string;
  projectKey: string;
  clientId: string | null;
  clientName: string | null;
  clientCode: string | null;
  departmentCode: string | null;
  name: string;
  description: string | null;
  serviceLine: string;
  status: string;
  priority: string;
}

interface ClientOption {
  id: string;
  clientCode: string;
  name: string;
}

interface DepartmentOption {
  id: string;
  code: string;
  name: string;
}

const SERVICE_LINES = [
  "ENGINEERING",
  "CYBERSECURITY",
  "AI_AUTOMATION",
  "CLOUD_INFRASTRUCTURE",
  "ACADEMY",
  "ADVISORY",
] as const;

const PROJECT_STATUSES = [
  "SCOPING",
  "ACTIVE",
  "AT_RISK",
  "ON_HOLD",
  "COMPLETED",
  "ARCHIVED",
] as const;

const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;

function priorityTone(p: string): "rose" | "amber" | "blue" | "neutral" {
  if (p === "CRITICAL") return "rose";
  if (p === "HIGH") return "amber";
  if (p === "MEDIUM") return "blue";
  return "neutral";
}

export function ProjectsManager({
  initialProjects,
  clients,
  departments,
  canWrite,
}: {
  initialProjects: ProjectRow[];
  clients: ClientOption[];
  departments: DepartmentOption[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const [projectKey, setProjectKey] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [clientId, setClientId] = useState(clients[0]?.id ?? "");
  const [departmentId, setDepartmentId] = useState(departments[0]?.id ?? "");
  const [serviceLine, setServiceLine] =
    useState<(typeof SERVICE_LINES)[number]>("ENGINEERING");
  const [priority, setPriority] =
    useState<(typeof PRIORITIES)[number]>("MEDIUM");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setBusyId("create");
    setError(null);
    try {
      const res = await fetch("/api/v1/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectKey: projectKey.trim().toUpperCase(),
          name: name.trim(),
          description: description.trim() || undefined,
          clientId: clientId || undefined,
          departmentId: departmentId || undefined,
          serviceLine,
          priority,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to create project.");
        return;
      }
      setProjectKey("");
      setName("");
      setDescription("");
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function handleStatusChange(projectId: string, status: string) {
    setBusyId(projectId);
    setError(null);
    try {
      const res = await fetch(`/api/v1/projects/${projectId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to update project status.");
        return;
      }
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="lg:col-span-2">
        <Panel
          title="Delivery Projects"
          subtitle={`${initialProjects.length} active & scoped tenant projects`}
        >
          {error && (
            <div className="mb-4 rounded border border-rose-500/40 bg-rose-950/50 p-3 text-xs text-rose-200">
              {error}
            </div>
          )}
          {initialProjects.length === 0 ? (
            <EmptyState
              title="No projects initialized"
              description="Create a project here or convert an approved website enquiry."
            />
          ) : (
            <div className="space-y-3">
              {initialProjects.map((project) => (
                <div
                  key={project.id}
                  className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-[#26313D] bg-[#080B10] p-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-[#38BDF8]">
                        {project.projectKey}
                      </span>
                      <span className="text-sm font-semibold text-[#E8EDF2]">
                        {project.name}
                      </span>
                      <Badge tone={priorityTone(project.priority)}>
                        {project.priority}
                      </Badge>
                      <Badge tone="emerald">
                        {project.serviceLine.replaceAll("_", " ")}
                      </Badge>
                    </div>
                    {project.description && (
                      <p className="max-w-2xl text-xs text-slate-400">
                        {project.description}
                      </p>
                    )}
                    <p className="font-mono text-[11px] text-slate-500">
                      Client:{" "}
                      {project.clientName
                        ? `${project.clientCode ?? ""} ${project.clientName}`
                        : "Internal"}{" "}
                      · Dept: {project.departmentCode ?? "Unassigned"}
                    </p>
                  </div>

                  {canWrite && (
                    <select
                      aria-label={`Status for ${project.projectKey}`}
                      disabled={busyId === project.id}
                      value={project.status}
                      onChange={(e) =>
                        void handleStatusChange(project.id, e.target.value)
                      }
                      className="rounded-lg border border-[#26313D] bg-[#121820] px-2.5 py-1.5 text-xs text-[#E8EDF2]"
                    >
                      {PROJECT_STATUSES.map((s) => (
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
        title="Initialize Project"
        subtitle="Bind delivery scope to client account and department"
      >
        {!canWrite ? (
          <p className="text-xs text-slate-400">
            Requires <code className="text-[#38BDF8]">projects:write</code>{" "}
            permission.
          </p>
        ) : (
          <form onSubmit={(e) => void handleCreate(e)} className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block text-slate-300">Project Key</label>
              <input
                required
                value={projectKey}
                onChange={(e) => setProjectKey(e.target.value)}
                placeholder="PRJ-ZERO-TRUST-01"
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 font-mono text-[#E8EDF2]"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-300">Project Title</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Zero-Trust Cloud Baseline"
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-[#E8EDF2]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-slate-300">Service Line</label>
                <select
                  value={serviceLine}
                  onChange={(e) =>
                    setServiceLine(
                      e.target.value as (typeof SERVICE_LINES)[number]
                    )
                  }
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 text-[#E8EDF2]"
                >
                  {SERVICE_LINES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-slate-300">Priority</label>
                <select
                  value={priority}
                  onChange={(e) =>
                    setPriority(e.target.value as (typeof PRIORITIES)[number])
                  }
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 text-[#E8EDF2]"
                >
                  {PRIORITIES.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-slate-300">Client Account</label>
              <select
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 text-[#E8EDF2]"
              >
                <option value="">Internal / No External Client</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.clientCode} — {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-slate-300">Owning Department</label>
              <select
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 text-[#E8EDF2]"
              >
                <option value="">Unassigned</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-slate-300">Scope Summary</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Deliverables, security requirements, and acceptance criteria."
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-[#E8EDF2]"
              />
            </div>
            <button
              type="submit"
              disabled={busyId === "create"}
              className="w-full rounded-lg bg-[#00D9A0] px-4 py-2 text-xs font-semibold text-[#080B10] transition-colors hover:bg-[#00D9A0]/90 disabled:opacity-50"
            >
              {busyId === "create" ? "Initializing..." : "Create Project"}
            </button>
          </form>
        )}
      </Panel>
    </div>
  );
}
