"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";

export function WorkspaceEnrollment({ tenantId, canEnroll }: { tenantId: string; canEnroll: boolean }) {
  const router = useRouter();
  const pending = useRef(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEnroll || pending.current) return;
    const form = event.currentTarget;
    const userId = String(new FormData(form).get("userId") ?? "").trim();
    pending.current = true;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/v1/workspace-enrollment", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, tenantId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Enrollment failed.");
      form.reset();
      setMessage("Member enrolled. Their private desk is available when they sign in.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Enrollment failed.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <section className="space-y-3 rounded-xl border border-slate-700 bg-slate-900/60 p-4">
    <h2 className="font-semibold text-slate-100">Enroll a workspace member</h2>
    <p className="text-sm text-slate-300">Use an existing Shadowroot account UUID. Enrollment grants viewer access and an account-private desk.</p>
    {!canEnroll ? <p className="text-sm text-amber-200">Verify MFA to enroll an account.</p> :
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <label className="grid min-w-0 grow gap-1 text-sm text-slate-100">Account UUID
          <input name="userId" required maxLength={36} className="rounded-md border border-slate-600 bg-slate-950 px-3 py-2" />
        </label>
        <button type="submit" disabled={busy} className="rounded-md bg-emerald-300 px-3 py-2 text-slate-950 disabled:opacity-50">Enroll member</button>
      </form>}
    <p role="status" className="text-sm text-slate-200">{message}</p>
  </section>;
}
