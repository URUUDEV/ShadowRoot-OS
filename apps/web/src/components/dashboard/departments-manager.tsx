"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Badge, EmptyState, Panel } from "@/components/ui/primitives";

interface DepartmentRecord {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: "ACTIVE" | "ARCHIVED";
}

export function DepartmentsManager({
  initialDepartments,
  canWrite,
}: {
  initialDepartments: DepartmentRecord[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/departments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: code.trim().toUpperCase(),
          name: name.trim(),
          description: description.trim() || undefined,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to create department.");
        return;
      }
      setCode("");
      setName("");
      setDescription("");
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  async function toggleStatus(dept: DepartmentRecord) {
    const nextStatus = dept.status === "ACTIVE" ? "ARCHIVED" : "ACTIVE";
    const res = await fetch("/api/v1/departments", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ departmentId: dept.id, status: nextStatus }),
    });
    if (res.ok) {
      router.refresh();
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="lg:col-span-2">
        <Panel
          title="Organizational Departments"
          subtitle="Tenant-isolated operational units governing RBAC scopes, AI agents, and tasks."
        >
          {initialDepartments.length === 0 ? (
            <EmptyState
              title="No departments configured"
              description="Register your first operational department (e.g., SEC-OPS, ENG-CORE, THREAT-INTEL)."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="pb-3 font-medium">Code</th>
                    <th className="pb-3 font-medium">Department</th>
                    <th className="pb-3 font-medium">Status</th>
                    {canWrite && (
                      <th className="pb-3 text-right font-medium">Action</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {initialDepartments.map((dept) => (
                    <tr key={dept.id}>
                      <td className="py-3 font-mono text-[#38BDF8]">{dept.code}</td>
                      <td className="py-3">
                        <p className="font-medium text-slate-100">{dept.name}</p>
                        {dept.description && (
                          <p className="mt-0.5 text-slate-400">
                            {dept.description}
                          </p>
                        )}
                      </td>
                      <td className="py-3">
                        <Badge
                          tone={dept.status === "ACTIVE" ? "emerald" : "neutral"}
                        >
                          {dept.status}
                        </Badge>
                      </td>
                      {canWrite && (
                        <td className="py-3 text-right">
                          <button
                            type="button"
                            onClick={() => void toggleStatus(dept)}
                            className="rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:border-cyan-500/50"
                          >
                            {dept.status === "ACTIVE" ? "Archive" : "Restore"}
                          </button>
                        </td>
                      )}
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
          title="Register Department"
          subtitle="Creates department and emits audit event"
        >
          {error && (
            <div className="mb-3 rounded border border-rose-500/40 bg-rose-950/50 p-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}
          <form onSubmit={(e) => void handleCreate(e)} className="space-y-3">
            <div>
              <label
                htmlFor="dept-code"
                className="mb-1 block text-xs text-slate-300"
              >
                Code (Uppercase)
              </label>
              <input
                id="dept-code"
                required
                placeholder="SEC-OPS"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#070b12] px-3 py-2 font-mono text-xs text-slate-100"
              />
            </div>
            <div>
              <label
                htmlFor="dept-name"
                className="mb-1 block text-xs text-slate-300"
              >
                Name
              </label>
              <input
                id="dept-name"
                required
                placeholder="Security Operations"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#070b12] px-3 py-2 text-xs text-slate-100"
              />
            </div>
            <div>
              <label
                htmlFor="dept-desc"
                className="mb-1 block text-xs text-slate-300"
              >
                Mandate / Description
              </label>
              <textarea
                id="dept-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#070b12] px-3 py-2 text-xs text-slate-100"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-[#00D9A0] px-4 py-2 text-xs font-semibold text-[#080B10] hover:bg-[#00D9A0]/90 disabled:opacity-50"
            >
              {submitting ? "Creating..." : "Create Department"}
            </button>
          </form>
        </Panel>
      )}
    </div>
  );
}
