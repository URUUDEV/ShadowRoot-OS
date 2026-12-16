"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/primitives";

export interface EnquiryStructuredContext {
  relatedServices: string | null;
  startingPoint: string | null;
  academyProgramme: string | null;
}

export interface EnquiryRow {
  id: string;
  reference: string;
  kind: string;
  service: string;
  status: string;
  assigneeUserId: string | null;
  assigneeName: string | null;
  assigneeEmail: string | null;
  isVerificationTest: boolean;
  nextAction: string | null;
  nextActionDueAt: string | null;
  triageNotes: string | null;
  closureReason: string | null;
  lastContactedAt: string | null;
  createdAt: string;
  updatedAt: string;
  brief: Record<string, unknown>;
  structuredContext?: EnquiryStructuredContext;
}

export interface HandlerMemberOption {
  userId: string;
  label: string;
}

interface DraftTriageState {
  status: string;
  assigneeUserId: string;
  isVerificationTest: boolean;
  nextAction: string;
  nextActionDueAt: string;
  triageNotes: string;
  closureReason: string;
}

const STATUSES = ["NEW", "REVIEWING", "CONTACTED", "CLOSED", "SPAM"] as const;
const ACTIVE_STATUSES = new Set(["NEW", "REVIEWING", "CONTACTED"]);

type QueueView =
  | "DAILY_QUEUE"
  | "UNASSIGNED"
  | "ALL_LEADS"
  | "VERIFICATION_TESTS";

function statusTone(
  s: string
): "emerald" | "blue" | "amber" | "rose" | "neutral" {
  if (s === "NEW") return "amber";
  if (s === "REVIEWING") return "blue";
  if (s === "CONTACTED") return "emerald";
  if (s === "SPAM") return "rose";
  return "neutral";
}

function formatBriefValue(value: unknown): string {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return Object.entries(value as Record<string, unknown>)
      .filter(
        ([, nestedVal]) =>
          nestedVal !== undefined && nestedVal !== null && nestedVal !== ""
      )
      .map(([nestedKey, nestedVal]) => `${nestedKey}=${String(nestedVal)}`)
      .join(", ");
  }
  return String(value);
}

function toDateInputValue(iso: string | null): string {
  if (!iso) return "";
  return iso.slice(0, 10);
}

function isDueTodayOrOverdue(iso: string | null): boolean {
  if (!iso) return false;
  const dueMs = Date.parse(iso);
  if (!Number.isFinite(dueMs)) return false;
  const endOfToday = new Date();
  endOfToday.setUTCHours(23, 59, 59, 999);
  return dueMs <= endOfToday.getTime();
}

export function WebsiteInbox({
  enquiries,
  members,
  canWrite,
}: {
  enquiries: EnquiryRow[];
  members: HandlerMemberOption[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const [queueView, setQueueView] = useState<QueueView>("DAILY_QUEUE");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [convertedProjectKey, setConvertedProjectKey] = useState<string | null>(
    null
  );
  const [drafts, setDrafts] = useState<Record<string, DraftTriageState>>({});

  function getDraft(item: EnquiryRow): DraftTriageState {
    return (
      drafts[item.id] ?? {
        status: item.status,
        assigneeUserId: item.assigneeUserId ?? "",
        isVerificationTest: item.isVerificationTest,
        nextAction: item.nextAction ?? "",
        nextActionDueAt: toDateInputValue(item.nextActionDueAt),
        triageNotes: item.triageNotes ?? "",
        closureReason: item.closureReason ?? "",
      }
    );
  }

  function patchDraft(item: EnquiryRow, patch: Partial<DraftTriageState>) {
    const current = getDraft(item);
    setDrafts((prev) => ({
      ...prev,
      [item.id]: { ...current, ...patch },
    }));
  }

  async function saveTriage(item: EnquiryRow) {
    const draft = getDraft(item);
    setBusy(`save:${item.id}`);
    setMessage("");
    setErrorMsg("");
    try {
      const response = await fetch("/api/v1/website-enquiries", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: item.id,
          status: draft.status,
          assigneeUserId: draft.assigneeUserId || null,
          isVerificationTest: draft.isVerificationTest,
          nextAction: draft.nextAction.trim() || null,
          nextActionDueAt: draft.nextActionDueAt.trim() || null,
          triageNotes: draft.triageNotes.trim() || null,
          closureReason: draft.closureReason.trim() || null,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        setErrorMsg(
          json.error ?? "Could not save follow-up update. Check permissions."
        );
        return;
      }
      setMessage(`Saved follow-up record for ${item.reference}.`);
      router.refresh();
    } catch {
      setErrorMsg("Could not update enquiry. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function convertToProject(item: EnquiryRow) {
    setBusy(`convert:${item.id}`);
    setMessage("");
    setErrorMsg("");
    setConvertedProjectKey(null);
    try {
      const response = await fetch(
        `/api/v1/website-enquiries/${item.id}/convert`,
        {
          method: "POST",
        }
      );
      const json = (await response.json()) as {
        error?: string;
        project?: { projectKey: string };
      };
      if (!response.ok) {
        setErrorMsg(json.error ?? "Could not convert enquiry to project.");
        return;
      }
      setConvertedProjectKey(json.project?.projectKey ?? null);
      setMessage(
        `Converted ${item.reference} into client & project ${json.project?.projectKey ?? ""}.`
      );
      router.refresh();
    } catch {
      setErrorMsg("Could not convert enquiry. Check permissions and try again.");
    } finally {
      setBusy(null);
    }
  }

  const customerLeads = enquiries.filter((e) => !e.isVerificationTest);
  const activeCustomerLeads = customerLeads.filter((e) =>
    ACTIVE_STATUSES.has(e.status)
  );
  const unassignedActiveLeads = activeCustomerLeads.filter(
    (e) => !e.assigneeUserId
  );
  const dueOrOverdueLeads = activeCustomerLeads.filter((e) =>
    isDueTodayOrOverdue(e.nextActionDueAt)
  );
  const verificationRecords = enquiries.filter((e) => e.isVerificationTest);

  const visibleEnquiries = enquiries.filter((e) => {
    if (statusFilter !== "ALL" && e.status !== statusFilter) {
      return false;
    }
    if (queueView === "DAILY_QUEUE") {
      return !e.isVerificationTest && ACTIVE_STATUSES.has(e.status);
    }
    if (queueView === "UNASSIGNED") {
      return (
        !e.isVerificationTest &&
        ACTIVE_STATUSES.has(e.status) &&
        !e.assigneeUserId
      );
    }
    if (queueView === "ALL_LEADS") {
      return !e.isVerificationTest;
    }
    return e.isVerificationTest;
  });

  return (
    <section className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#26313D] bg-[#121820] p-4">
          <p className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
            Active Customer Queue
          </p>
          <p className="mt-1 font-heading text-2xl font-semibold text-[#E8EDF2]">
            {activeCustomerLeads.length}
          </p>
          <p className="mt-0.5 text-xs text-slate-400">
            NEW, REVIEWING, or CONTACTED leads
          </p>
        </div>

        <div className="rounded-xl border border-[#26313D] bg-[#121820] p-4">
          <p className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
            Unassigned Leads
          </p>
          <p className="mt-1 font-heading text-2xl font-semibold text-amber-300">
            {unassignedActiveLeads.length}
          </p>
          <p className="mt-0.5 text-xs text-slate-400">
            Awaiting handler assignment
          </p>
        </div>

        <div className="rounded-xl border border-[#26313D] bg-[#121820] p-4">
          <p className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
            Due Today / Overdue
          </p>
          <p className="mt-1 font-heading text-2xl font-semibold text-[#38BDF8]">
            {dueOrOverdueLeads.length}
          </p>
          <p className="mt-0.5 text-xs text-slate-400">
            Scheduled next actions requiring review
          </p>
        </div>

        <div className="rounded-xl border border-[#26313D] bg-[#121820] p-4">
          <p className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
            Verification / Test Records
          </p>
          <p className="mt-1 font-heading text-2xl font-semibold text-slate-300">
            {verificationRecords.length}
          </p>
          <p className="mt-0.5 text-xs text-slate-400">
            Isolated from customer lead counts
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#26313D] bg-[#121820] p-3 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["DAILY_QUEUE", `Daily Follow-Up (${activeCustomerLeads.length})`],
              ["UNASSIGNED", `Unassigned (${unassignedActiveLeads.length})`],
              ["ALL_LEADS", `All Customer Leads (${customerLeads.length})`],
              [
                "VERIFICATION_TESTS",
                `Verification Tests (${verificationRecords.length})`,
              ],
            ] as const
          ).map(([viewKey, label]) => (
            <button
              key={viewKey}
              type="button"
              onClick={() => setQueueView(viewKey)}
              className={`rounded-lg px-3 py-1.5 font-medium transition ${
                queueView === viewKey
                  ? "bg-[#00D9A0] text-[#080B10]"
                  : "border border-[#26313D] bg-[#080B10] text-slate-300 hover:border-[#38BDF8]/50"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="text-slate-300">
            Status{" "}
            <select
              className="ml-1.5 rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-1.5 text-[#E8EDF2]"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              {["ALL", ...STATUSES].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => router.refresh()}
            className="rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-1.5 font-medium text-[#E8EDF2] hover:border-[#38BDF8]/60"
          >
            Refresh
          </button>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/40 bg-rose-950/50 p-3 text-xs text-rose-200"
        >
          {errorMsg}
        </div>
      )}

      {message && (
        <p
          role="status"
          aria-live="polite"
          className="rounded-lg border border-[#00D9A0]/40 bg-[#00D9A0]/10 p-3 text-xs text-[#E8EDF2]"
        >
          {message}{" "}
          {convertedProjectKey && (
            <Link
              href="/dashboard/projects"
              className="ml-2 text-[#38BDF8] underline hover:text-[#38BDF8]/80"
            >
              Open Projects ({convertedProjectKey})
            </Link>
          )}
        </p>
      )}

      {visibleEnquiries.map((e) => {
        const visitorName = String(
          e.brief.fullName ?? e.brief.name ?? "Visitor"
        );
        const subject = e.brief.subject ? String(e.brief.subject) : null;
        const draft = getDraft(e);
        const ctx = e.structuredContext;
        const dueAlert =
          ACTIVE_STATUSES.has(e.status) &&
          isDueTodayOrOverdue(e.nextActionDueAt);

        return (
          <details
            key={e.id}
            className="rounded-xl border border-[#26313D] bg-[#121820] p-5"
          >
            <summary className="cursor-pointer break-words">
              <div className="inline-flex flex-wrap items-center gap-2">
                <strong className="font-heading text-sm text-[#E8EDF2]">
                  {visitorName} ·{" "}
                  {e.kind === "ACADEMY"
                    ? "Academy Programme Enquiry"
                    : e.service.replaceAll("_", " ")}
                  {subject ? ` — ${subject}` : ""}
                </strong>
                <Badge tone={statusTone(e.status)}>{e.status}</Badge>
                {e.isVerificationTest && (
                  <Badge tone="rose">VERIFICATION TEST</Badge>
                )}
                {e.assigneeName || e.assigneeEmail ? (
                  <Badge tone="blue">
                    Handler: {e.assigneeName ?? e.assigneeEmail}
                  </Badge>
                ) : (
                  <Badge tone="amber">Unassigned</Badge>
                )}
                {dueAlert && <Badge tone="rose">Follow-Up Due</Badge>}
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-xs text-slate-400">
                <span>
                  {e.reference} ·{" "}
                  {new Date(e.createdAt)
                    .toISOString()
                    .slice(0, 16)
                    .replace("T", " ")}{" "}
                  UTC
                </span>
                {e.nextAction && (
                  <span className="text-[#00D9A0]">
                    · Next: {e.nextAction}
                    {e.nextActionDueAt
                      ? ` (due ${e.nextActionDueAt.slice(0, 10)})`
                      : ""}
                  </span>
                )}
              </div>

              {(ctx?.academyProgramme ||
                ctx?.startingPoint ||
                ctx?.relatedServices) && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {ctx.academyProgramme && (
                    <Badge tone="emerald">
                      Programme: {ctx.academyProgramme}
                    </Badge>
                  )}
                  {ctx.startingPoint && (
                    <Badge tone="blue">Starter: {ctx.startingPoint}</Badge>
                  )}
                  {ctx.relatedServices && (
                    <Badge tone="neutral">
                      Related: {ctx.relatedServices}
                    </Badge>
                  )}
                </div>
              )}
            </summary>

            <dl className="mt-5 grid gap-4 border-t border-[#26313D] pt-4 sm:grid-cols-2">
              {Object.entries(e.brief)
                .filter(([key, value]) => {
                  if (key === "consent") return false;
                  const formatted = formatBriefValue(value);
                  return (
                    value !== undefined && value !== null && formatted !== ""
                  );
                })
                .map(([key, value]) => (
                  <div
                    key={key}
                    className={key === "message" ? "sm:col-span-2" : ""}
                  >
                    <dt className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
                      {key}
                    </dt>
                    <dd className="mt-1 whitespace-pre-wrap break-words rounded-lg border border-[#26313D]/60 bg-[#080B10] p-2.5 text-xs text-[#E8EDF2]">
                      {formatBriefValue(value)}
                    </dd>
                  </div>
                ))}
            </dl>

            <div className="mt-5 space-y-4 rounded-xl border border-[#26313D] bg-[#080B10] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-heading text-xs font-semibold text-[#E8EDF2]">
                  Operator Ownership & Daily Follow-Up Record
                </p>
                {e.lastContactedAt && (
                  <span className="font-mono text-[11px] text-slate-400">
                    First contacted:{" "}
                    {new Date(e.lastContactedAt).toISOString().slice(0, 16)}Z
                  </span>
                )}
              </div>

              <div className="grid gap-3 md:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs text-slate-300">
                    Review Status
                  </label>
                  <select
                    aria-label={`Status for ${e.reference}`}
                    disabled={!canWrite || busy !== null}
                    value={draft.status}
                    onChange={(ev) =>
                      patchDraft(e, { status: ev.target.value })
                    }
                    className="w-full rounded-lg border border-[#26313D] bg-[#121820] px-3 py-2 text-xs text-[#E8EDF2]"
                  >
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-slate-300">
                    Assigned Handler
                  </label>
                  <select
                    aria-label={`Handler for ${e.reference}`}
                    disabled={!canWrite || busy !== null}
                    value={draft.assigneeUserId}
                    onChange={(ev) =>
                      patchDraft(e, { assigneeUserId: ev.target.value })
                    }
                    className="w-full rounded-lg border border-[#26313D] bg-[#121820] px-3 py-2 text-xs text-[#E8EDF2]"
                  >
                    <option value="">Unassigned</option>
                    {members.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-slate-300">
                    Next Action Due Date
                  </label>
                  <input
                    type="date"
                    disabled={!canWrite || busy !== null}
                    value={draft.nextActionDueAt}
                    onChange={(ev) =>
                      patchDraft(e, { nextActionDueAt: ev.target.value })
                    }
                    className="w-full rounded-lg border border-[#26313D] bg-[#121820] px-3 py-2 font-mono text-xs text-[#E8EDF2]"
                  />
                </div>

                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      disabled={!canWrite || busy !== null}
                      checked={draft.isVerificationTest}
                      onChange={(ev) =>
                        patchDraft(e, {
                          isVerificationTest: ev.target.checked,
                        })
                      }
                    />
                    <span>Verification / Smoke Test Record</span>
                  </label>
                </div>

                <div className="md:col-span-2">
                  <label className="mb-1 block text-xs text-slate-300">
                    Agreed Next Action
                  </label>
                  <input
                    type="text"
                    maxLength={400}
                    disabled={!canWrite || busy !== null}
                    value={draft.nextAction}
                    onChange={(ev) =>
                      patchDraft(e, { nextAction: ev.target.value })
                    }
                    placeholder="e.g. Call customer via requested phone/email to clarify scope & timeline"
                    className="w-full rounded-lg border border-[#26313D] bg-[#121820] px-3 py-2 text-xs text-[#E8EDF2]"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="mb-1 block text-xs text-slate-300">
                    Proposal Outcome / Closure Reason
                  </label>
                  <input
                    type="text"
                    maxLength={500}
                    disabled={!canWrite || busy !== null}
                    value={draft.closureReason}
                    onChange={(ev) =>
                      patchDraft(e, { closureReason: ev.target.value })
                    }
                    placeholder="e.g. Written proposal sent; converted to scoping project / closed after test check"
                    className="w-full rounded-lg border border-[#26313D] bg-[#121820] px-3 py-2 text-xs text-[#E8EDF2]"
                  />
                </div>

                <div className="md:col-span-4">
                  <label className="mb-1 block text-xs text-slate-300">
                    Contact Outcome & Clarification Notes (requirements,
                    dependencies, budget, timing)
                  </label>
                  <textarea
                    rows={3}
                    maxLength={4000}
                    disabled={!canWrite || busy !== null}
                    value={draft.triageNotes}
                    onChange={(ev) =>
                      patchDraft(e, { triageNotes: ev.target.value })
                    }
                    placeholder="Record outreach channel used, customer response, missing requirements, and agreed follow-up window..."
                    className="w-full rounded-lg border border-[#26313D] bg-[#121820] px-3 py-2 text-xs text-[#E8EDF2]"
                  />
                </div>
              </div>

              {canWrite && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#26313D] pt-3">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void saveTriage(e)}
                    className="rounded-lg bg-[#00D9A0] px-4 py-2 text-xs font-semibold text-[#080B10] transition hover:bg-[#00D9A0]/90 disabled:opacity-50"
                  >
                    {busy === `save:${e.id}`
                      ? "Saving Follow-Up…"
                      : "Save Follow-Up Record"}
                  </button>
                  <Link className="rounded-lg border border-emerald-300 px-4 py-2 text-xs text-emerald-300" href={`/dashboard/website-enquiries/${e.id}/proposal`}>Prepare / review proposal</Link>

                  <button
                    type="button"
                    disabled={busy !== null || draft.isVerificationTest}
                    onClick={() => void convertToProject(e)}
                    title={
                      draft.isVerificationTest
                        ? "Verification/test records are blocked from customer conversion."
                        : "Create a linked Client and Scoping Project from this enquiry."
                    }
                    className="rounded-lg border border-[#38BDF8]/50 bg-[#38BDF8]/10 px-3 py-2 text-xs font-semibold text-[#38BDF8] transition hover:bg-[#38BDF8]/20 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {busy === `convert:${e.id}`
                      ? "Converting…"
                      : "Convert to Client & Project"}
                  </button>
                </div>
              )}
            </div>
          </details>
        );
      })}

      {visibleEnquiries.length === 0 && (
        <p className="rounded-xl border border-dashed border-[#26313D] bg-[#080B10] p-8 text-center text-xs text-slate-400">
          No enquiries match the selected follow-up queue and status filter.
        </p>
      )}

      <p className="text-xs text-slate-500">
        Enquiry text is untrusted visitor content. Confirming receipt issues a{" "}
        <code>SUB-...</code> reference only — no automatic agent execution,
        unapproved outbound emails, course enrolment, or response-time SLA is
        implied.
      </p>
    </section>
  );
}
