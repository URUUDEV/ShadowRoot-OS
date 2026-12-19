"use client";

import { useState } from "react";

type Entry = { revision: number; operation: "INSERT" | "UPDATE"; recordedAt: string };

export function PersonalAuditPanel({ signingConfigured }: { signingConfigured: boolean }) {
  const [records, setRecords] = useState<Entry[] | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function requestAudit(download: boolean) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/v1/personal-desk/audit", {
        method: download ? "POST" : "GET", cache: "no-store",
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error ?? "Audit history is unavailable.");
      }
      if (!download) {
        const result = await response.json();
        setRecords(result.records);
        return;
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "personal-desk-audit.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Audit history is unavailable.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="space-y-3 rounded-xl border border-slate-700 bg-slate-900/60 p-4 text-slate-100">
    <h2 className="font-semibold">Personal Desk audit history</h2>
    <div className="flex flex-wrap gap-2">
      <button disabled={busy} className="rounded-md border border-slate-500 px-3 py-2 text-sm"
        onClick={() => void requestAudit(false)}>Load recent changes</button>
      {signingConfigured && <button disabled={busy} className="rounded-md border border-slate-500 px-3 py-2 text-sm"
        onClick={() => void requestAudit(true)}>Download signed audit</button>}
    </div>
    {records && (records.length ? <ul className="space-y-1 text-sm">
      {records.map(entry => <li key={entry.revision}>
        Revision {entry.revision} · {entry.operation === "INSERT" ? "Created" : "Updated"} ·{" "}
        {new Date(entry.recordedAt).toLocaleString("en-ZM")}
      </li>)}
    </ul> : <p className="text-sm text-slate-300">No audited changes yet.</p>)}
    {message && <p role="alert" className="text-sm text-rose-300">{message}</p>}
  </section>;
}
