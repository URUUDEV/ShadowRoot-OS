"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Badge, EmptyState, Panel } from "@/components/ui/primitives";

interface ClientRow {
  id: string;
  clientCode: string;
  name: string;
  industry: string | null;
  tier: string;
  status: string;
  primaryContactName: string | null;
  primaryContactEmail: string | null;
}

const CLIENT_TIERS = ["ENTERPRISE", "GROWTH", "STANDARD", "ACADEMY"] as const;
const CLIENT_STATUSES = ["PROSPECT", "ACTIVE", "PAUSED", "ARCHIVED"] as const;

function statusTone(status: string): "emerald" | "blue" | "amber" | "neutral" {
  if (status === "ACTIVE") return "emerald";
  if (status === "PROSPECT") return "blue";
  if (status === "PAUSED") return "amber";
  return "neutral";
}

export function ClientsManager({
  initialClients,
  projectCountsByClient,
  canWrite,
}: {
  initialClients: ClientRow[];
  projectCountsByClient: Record<string, number>;
  canWrite: boolean;
}) {
  const router = useRouter();
  const [clientCode, setClientCode] = useState("");
  const [name, setName] = useState("");
  const [industry, setIndustry] = useState("");
  const [tier, setTier] = useState<(typeof CLIENT_TIERS)[number]>("ENTERPRISE");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setBusyId("create");
    setError(null);
    try {
      const res = await fetch("/api/v1/clients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientCode: clientCode.trim().toUpperCase(),
          name: name.trim(),
          industry: industry.trim() || undefined,
          tier,
          primaryContactName: contactName.trim() || undefined,
          primaryContactEmail: contactEmail.trim() || undefined,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to create client account.");
        return;
      }
      setClientCode("");
      setName("");
      setIndustry("");
      setContactName("");
      setContactEmail("");
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function handleStatusChange(clientId: string, status: string) {
    setBusyId(clientId);
    setError(null);
    try {
      const res = await fetch(`/api/v1/clients/${clientId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to update client status.");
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
          title="Client Directory"
          subtitle={`${initialClients.length} tenant-isolated client accounts`}
        >
          {error && (
            <div className="mb-4 rounded border border-rose-500/40 bg-rose-950/50 p-3 text-xs text-rose-200">
              {error}
            </div>
          )}
          {initialClients.length === 0 ? (
            <EmptyState
              title="No client accounts recorded"
              description="Create a client account here or convert a triaged website enquiry."
            />
          ) : (
            <div className="space-y-3">
              {initialClients.map((client) => (
                <div
                  key={client.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#26313D] bg-[#080B10] p-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-[#38BDF8]">
                        {client.clientCode}
                      </span>
                      <span className="text-sm font-semibold text-[#E8EDF2]">
                        {client.name}
                      </span>
                      <Badge tone={statusTone(client.status)}>
                        {client.status}
                      </Badge>
                      <Badge tone="neutral">{client.tier}</Badge>
                    </div>
                    <p className="text-xs text-slate-400">
                      {client.industry ?? "General Sector"} ·{" "}
                      {client.primaryContactName ?? "No primary contact"}
                      {client.primaryContactEmail
                        ? ` (${client.primaryContactEmail})`
                        : ""}{" "}
                      ·{" "}
                      <span className="font-mono text-[#00D9A0]">
                        {projectCountsByClient[client.id] ?? 0} projects
                      </span>
                    </p>
                  </div>

                  {canWrite && (
                    <select
                      aria-label={`Status for ${client.clientCode}`}
                      disabled={busyId === client.id}
                      value={client.status}
                      onChange={(e) =>
                        void handleStatusChange(client.id, e.target.value)
                      }
                      className="rounded-lg border border-[#26313D] bg-[#121820] px-2.5 py-1.5 text-xs text-[#E8EDF2]"
                    >
                      {CLIENT_STATUSES.map((s) => (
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
        title="Register Client Account"
        subtitle="Tenant-scoped enterprise & Academy relationship record"
      >
        {!canWrite ? (
          <p className="text-xs text-slate-400">
            Requires <code className="text-[#38BDF8]">clients:write</code>{" "}
            permission.
          </p>
        ) : (
          <form onSubmit={(e) => void handleCreate(e)} className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block text-slate-300">Client Code</label>
              <input
                required
                value={clientCode}
                onChange={(e) => setClientCode(e.target.value)}
                placeholder="CL-ACME-01"
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 font-mono text-[#E8EDF2]"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-300">Account Name</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Acme Financial Systems"
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-[#E8EDF2]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-slate-300">Tier</label>
                <select
                  value={tier}
                  onChange={(e) =>
                    setTier(e.target.value as (typeof CLIENT_TIERS)[number])
                  }
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 text-[#E8EDF2]"
                >
                  {CLIENT_TIERS.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-slate-300">Industry</label>
                <input
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  placeholder="FinTech"
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 text-[#E8EDF2]"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-slate-300">
                Primary Contact Name
              </label>
              <input
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Jane Doe"
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-[#E8EDF2]"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-300">
                Primary Contact Email
              </label>
              <input
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="security@acme.example"
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-[#E8EDF2]"
              />
            </div>
            <button
              type="submit"
              disabled={busyId === "create"}
              className="w-full rounded-lg bg-[#00D9A0] px-4 py-2 text-xs font-semibold text-[#080B10] transition-colors hover:bg-[#00D9A0]/90 disabled:opacity-50"
            >
              {busyId === "create" ? "Registering..." : "Create Client Account"}
            </button>
          </form>
        )}
      </Panel>
    </div>
  );
}
