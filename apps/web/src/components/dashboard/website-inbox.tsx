"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";

interface Enquiry {
  id: string;
  reference: string;
  kind: string;
  service: string;
  status: string;
  createdAt: string;
  brief: Record<string, unknown>;
}

const statuses = ["NEW", "REVIEWING", "CONTACTED", "CLOSED", "SPAM"];

function formatBriefValue(value: unknown): string {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return Object.entries(value as Record<string, unknown>)
      .filter(([, nestedVal]) => nestedVal !== undefined && nestedVal !== null && nestedVal !== "")
      .map(([nestedKey, nestedVal]) => `${nestedKey}=${String(nestedVal)}`)
      .join(", ");
  }
  return String(value);
}

export function WebsiteInbox({ enquiries }: { enquiries: Enquiry[] }) {
  const router = useRouter();
  const [filter, setFilter] = useState("ALL");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [convertedProjectKey, setConvertedProjectKey] = useState<string | null>(
    null
  );

  async function update(id: string, status: string) {
    setBusy(id);
    setMessage("");
    try {
      const response = await fetch("/api/v1/website-enquiries", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      if (!response.ok) throw new Error();
      setMessage("Enquiry status updated.");
      router.refresh();
    } catch {
      setMessage("Could not update. Check your access and try again.");
    } finally {
      setBusy(null);
    }
  }

  async function convertToProject(id: string) {
    setBusy(id);
    setMessage("");
    setConvertedProjectKey(null);
    try {
      const response = await fetch(`/api/v1/website-enquiries/${id}/convert`, {
        method: "POST",
      });
      const json = (await response.json()) as {
        error?: string;
        project?: { projectKey: string };
      };
      if (!response.ok) {
        setMessage(json.error ?? "Could not convert enquiry to project.");
        return;
      }
      setConvertedProjectKey(json.project?.projectKey ?? null);
      setMessage(
        `Converted enquiry into client & project ${json.project?.projectKey ?? ""}.`
      );
      router.refresh();
    } catch {
      setMessage("Could not convert enquiry. Check permissions and try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-4 text-xs">
        <label>
          Status{" "}
          <select
            className="ml-2 rounded-lg border border-[#26313D] bg-[#080B10] p-2 text-[#E8EDF2]"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            {["ALL", ...statuses].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <span className="font-mono text-xs text-slate-400">
          Latest {enquiries.length} enquiries
        </span>
        <button
          type="button"
          onClick={() => router.refresh()}
          className="rounded-lg border border-[#26313D] bg-[#121820] px-3 py-2 text-xs font-medium text-[#E8EDF2] hover:border-[#38BDF8]/60"
        >
          Refresh
        </button>
      </div>
      <p role="status" aria-live="polite" className="text-xs text-[#00D9A0]">
        {message}{" "}
        {convertedProjectKey && (
          <Link
            href="/dashboard/projects"
            className="ml-2 underline text-[#38BDF8] hover:text-[#38BDF8]/80"
          >
            Open Projects ({convertedProjectKey})
          </Link>
        )}
      </p>
      {enquiries
        .filter((e) => filter === "ALL" || e.status === filter)
        .map((e) => {
          const visitorName = String(
            e.brief.fullName ?? e.brief.name ?? "Visitor"
          );
          const subject = e.brief.subject ? String(e.brief.subject) : null;
          return (
            <details
              key={e.id}
              className="rounded-xl border border-[#26313D] bg-[#121820] p-5"
            >
              <summary className="cursor-pointer break-words">
                <strong className="font-heading text-[#E8EDF2]">
                  {visitorName} · {e.kind === "ACADEMY" ? "Academy interest" : e.service.replaceAll("_", " ")}
                  {subject ? ` — ${subject}` : ""}
                </strong>
                <span className="ml-3 font-mono text-xs text-[#00D9A0]">
                  {e.status}
                </span>
                <p className="mt-2 font-mono text-xs text-slate-400">
                  {e.reference} ·{" "}
                  {new Date(e.createdAt).toISOString().slice(0, 16).replace("T", " ")}{" "}
                  UTC
                </p>
              </summary>
              <dl className="mt-5 grid gap-4 sm:grid-cols-2">
                {Object.entries(e.brief)
                  .filter(([key, value]) => {
                    if (key === "consent") return false;
                    const formatted = formatBriefValue(value);
                    return value !== undefined && value !== null && formatted !== "";
                  })
                  .map(([key, value]) => (
                    <div key={key}>
                      <dt className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
                        {key}
                      </dt>
                      <dd className="mt-1 whitespace-pre-wrap break-words text-xs text-[#E8EDF2]">
                        {formatBriefValue(value)}
                      </dd>
                    </div>
                  ))}
              </dl>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <label className="text-xs text-slate-300">
                  Review status{" "}
                  <select
                    aria-label={`Status for ${e.reference}`}
                    disabled={busy === e.id}
                    value={e.status}
                    onChange={(event) => void update(e.id, event.target.value)}
                    className="ml-2 rounded-lg border border-[#26313D] bg-[#080B10] p-2 text-xs text-[#E8EDF2]"
                  >
                    {statuses.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>

                <button
                  type="button"
                  disabled={busy === e.id}
                  onClick={() => void convertToProject(e.id)}
                  className="rounded-lg bg-[#00D9A0] px-3 py-2 text-xs font-semibold text-[#080B10] transition-colors hover:bg-[#00D9A0]/90 disabled:opacity-50"
                >
                  {busy === e.id ? "Working..." : "Convert to Client & Project"}
                </button>
              </div>
            </details>
          );
        })}
      {!enquiries.some((e) => filter === "ALL" || e.status === filter) && (
        <p className="rounded-xl border border-dashed border-[#26313D] bg-[#080B10] p-8 text-xs text-slate-400">
          No enquiries in this view.
        </p>
      )}
      <p className="text-xs text-slate-500">
        Enquiry text is untrusted visitor content. No automatic agent execution,
        client creation, booking or outbound messages.
      </p>
    </section>
  );
}
