"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

interface Enquiry { id: string; reference: string; kind: string; service: string; status: string; createdAt: string; brief: Record<string, string | boolean>; }
const statuses = ["NEW", "REVIEWING", "CONTACTED", "CLOSED", "SPAM"];
export function WebsiteInbox({ enquiries }: { enquiries: Enquiry[] }) {
  const router = useRouter();
  const [filter, setFilter] = useState("ALL"), [busy, setBusy] = useState<string | null>(null), [message, setMessage] = useState("");
  async function update(id: string, status: string) {
    setBusy(id); setMessage("");
    try { const response = await fetch("/api/v1/website-enquiries", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, status }) });
      if (!response.ok) throw new Error(); setMessage("Enquiry status updated."); router.refresh();
    } catch { setMessage("Could not update. Check your access and try again."); } finally { setBusy(null); }
  }
  return <section className="space-y-4">
    <div className="flex flex-wrap items-center gap-4 text-xs"><label>Status <select className="ml-2 rounded-lg border border-[#26313D] bg-[#080B10] p-2 text-[#E8EDF2]" value={filter} onChange={e=>setFilter(e.target.value)}>{["ALL", ...statuses].map(s=><option key={s}>{s}</option>)}</select></label><span className="font-mono text-xs text-slate-400">Latest {enquiries.length} enquiries · Project and Academy</span><button type="button" onClick={()=>router.refresh()} className="rounded-lg border border-[#26313D] bg-[#121820] px-3 py-2 text-xs font-medium text-[#E8EDF2] hover:border-[#38BDF8]/60">Refresh</button></div>
    <p role="status" aria-live="polite" className="text-xs text-[#00D9A0]">{message}</p>
    {enquiries.filter(e=>filter === "ALL" || e.status === filter).map(e=><details key={e.id} className="rounded-xl border border-[#26313D] bg-[#121820] p-5">
      <summary className="cursor-pointer break-words"><strong className="font-heading text-[#E8EDF2]">{String(e.brief.name)} · {e.kind === "ACADEMY" ? "Academy interest" : e.service.replaceAll("-", " ")}</strong><span className="ml-3 font-mono text-xs text-[#00D9A0]">{e.status}</span><p className="mt-2 font-mono text-xs text-slate-400">{e.reference} · {new Date(e.createdAt).toISOString().slice(0,16).replace("T", " ")} UTC</p></summary>
      <dl className="mt-5 grid gap-4 sm:grid-cols-2">{Object.entries(e.brief).filter(([key,value])=>key !== "consent" && value).map(([key,value])=><div key={key}><dt className="font-mono text-[11px] uppercase tracking-wider text-slate-400">{key}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-xs text-[#E8EDF2]">{String(value)}</dd></div>)}</dl>
      <label className="mt-5 block text-xs text-slate-300">Review status <select aria-label={`Status for ${e.reference}`} disabled={busy === e.id} value={e.status} onChange={event=>void update(e.id,event.target.value)} className="ml-2 rounded-lg border border-[#26313D] bg-[#080B10] p-2 text-xs text-[#E8EDF2]">{statuses.map(s=><option key={s}>{s}</option>)}</select></label>
    </details>)}
    {!enquiries.some(e=>filter === "ALL" || e.status === filter) && <p className="rounded-xl border border-dashed border-[#26313D] bg-[#080B10] p-8 text-xs text-slate-400">No enquiries in this view.</p>}
    <p className="text-xs text-slate-500">Enquiry text is untrusted visitor content. No automatic agent execution, client creation, booking or outbound messages.</p>
  </section>;
}
