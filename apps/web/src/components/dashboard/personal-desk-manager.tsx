"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import type { PersonalDesk, PersonalDeskSnapshot } from "@shadowroot/core";

const tracks = ["Shadowroot", "Virtual Ink", "Personal Finance"] as const;
const projectStates = ["Active", "On hold", "Done"] as const;
const actionStates = ["Ready", "Blocked", "On hold", "Done"] as const;
const actionTypes = ["Action", "Milestone"] as const;
const priorities = ["High", "Medium", "Low"] as const;
const prompts = [
  ["completed", "What did I complete?"], ["unfinished", "What remains unfinished?"],
  ["blockers", "What blocked progress?"], ["learned", "What did I learn?"],
  ["financial", "What financial decisions did I make?"],
  ["outcome", "What is next week’s most important result?"],
  ["stop", "What should I stop doing?"],
] as const;

type Scope = { tenantId: string; userId: string };
type Project = PersonalDesk["projects"][number];
type Action = PersonalDesk["actions"][number];
type Editor = { kind: "project" | "action"; id?: string; projectId?: string }
  | { kind: "priorities" | "idea" | "review" };

const panel = "min-w-0 rounded-xl border border-slate-700 bg-slate-900/60 p-4 sm:p-5";
const button = "rounded-md border border-slate-500 px-3 py-2 text-sm font-medium text-slate-100 hover:bg-slate-800 disabled:opacity-50";
const primary = "rounded-md bg-emerald-300 px-3 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-200 disabled:opacity-50";
const field = "min-w-0 w-full rounded-md border border-slate-600 bg-slate-950 px-3 py-2 text-slate-100";
const caption = "text-sm text-slate-300";

function localDay(date: Date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")].join("-");
}

function currentWeek() {
  const date = new Date();
  date.setDate(date.getDate() - (date.getDay() + 6) % 7);
  return localDay(date);
}

function TextField({ name, label, value, required, type = "text" }: {
  name: string; label: string; value?: string; required?: boolean; type?: "text" | "date";
}) {
  return <label className="grid gap-1 text-sm">{label}
    <input className={field} name={name} type={type} defaultValue={value} required={required} maxLength={160} />
  </label>;
}

function Notes({ name, label, value, required }: { name: string; label: string; value?: string; required?: boolean }) {
  return <label className="grid gap-1 text-sm">{label}
    <textarea className={field} name={name} defaultValue={value} rows={2} maxLength={700} required={required} />
  </label>;
}

function SelectField({ name, label, value, children }: {
  name: string; label: string; value?: string; children: ReactNode;
}) {
  return <label className="grid gap-1 text-sm">{label}
    <select className={field} name={name} defaultValue={value} required>{children}</select>
  </label>;
}

function replaceItem<T extends { id: string }>(rows: T[], item: T) {
  return rows.some(row => row.id === item.id)
    ? rows.map(row => row.id === item.id ? item : row)
    : [...rows, item];
}

function option(value: string) { return <option key={value}>{value}</option>; }

export function PersonalDeskManager({ scope, initial }: { scope: Scope; initial: PersonalDeskSnapshot }) {
  const [saved, setSaved] = useState(initial);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [notice, setNotice] = useState("");
  const saving = useRef(false);

  const doc = saved.document;
  const today = localDay(new Date());
  const week = currentWeek();
  const weekly = doc.reviews.find(row => row.week === week);
  const active = doc.projects.filter(row => row.status === "Active");
  const activeIds = new Set(active.map(row => row.id));
  const completed = new Set(doc.actions.filter(row => row.status === "Done").map(row => row.id));
  const open = doc.actions.filter(row => row.status !== "Done");
  const waiting = open.filter(row => row.status === "Blocked" || (row.dependsOn && !completed.has(row.dependsOn)));
  const overdue = open.filter(row => row.due && row.due < today);
  const ready = open.filter(row => row.status === "Ready" && !row.blocker && activeIds.has(row.projectId)
    && (!row.dependsOn || completed.has(row.dependsOn)));
  const next = ready.sort((a,b) =>
    Number(Boolean(b.due && b.due < today)) - Number(Boolean(a.due && a.due < today))
    || priorities.indexOf(a.priority) - priorities.indexOf(b.priority)
    || (a.due || "9999").localeCompare(b.due || "9999")
    || a.title.localeCompare(b.title))[0];
  const editingProject = editor?.kind === "project" ? doc.projects.find(row => row.id === editor.id) : undefined;
  const editingAction = editor?.kind === "action" ? doc.actions.find(row => row.id === editor.id) : undefined;

  function edit(value: Editor) {
    setProblem("");
    setNotice("");
    setEditor(value);
  }

  async function persist(document: PersonalDesk) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setProblem("");
    try {
      const response = await fetch("/api/v1/personal-desk", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...scope, revision: saved.revision, document }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Unable to save the desk.");
      setSaved(result as PersonalDeskSnapshot);
      setEditor(null);
      setNotice("Changes saved.");
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Unable to save the desk.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor) return;
    const data = new FormData(event.currentTarget);
    const value = (name: string) => String(data.get(name) ?? "").trim();
    if (editor.kind === "priorities") {
      void persist({ ...doc, priorities: [value("first"), value("second"), value("third")].filter(Boolean) });
    } else if (editor.kind === "project") {
      const item: Project = {
        id: editor.id ?? crypto.randomUUID(), title: value("title"),
        track: value("track") as Project["track"], status: value("status") as Project["status"],
        definitionOfDone: value("definitionOfDone"), due: value("due"),
      };
      void persist({ ...doc, projects: replaceItem(doc.projects, item) });
    } else if (editor.kind === "action") {
      const item: Action = {
        id: editor.id ?? crypto.randomUUID(), projectId: value("projectId"), title: value("title"),
        criteria: value("criteria"), priority: value("priority") as Action["priority"],
        status: value("status") as Action["status"], type: value("type") as Action["type"], due: value("due"),
        dependsOn: value("dependsOn") || null, blocker: value("blocker"), evidence: value("evidence"),
      };
      void persist({ ...doc, actions: replaceItem(doc.actions, item) });
    } else if (editor.kind === "idea") {
      void persist({ ...doc, ideas: [...doc.ideas, {
        id: crypto.randomUUID(), title: value("title"), track: value("track") as Project["track"],
        rationale: value("rationale"),
      }] });
    } else {
      const item = {
        week, completed: value("completed"), unfinished: value("unfinished"), blockers: value("blockers"),
        learned: value("learned"), financial: value("financial"), outcome: value("outcome"), stop: value("stop"),
      };
      void persist({ ...doc, reviews: [...doc.reviews.filter(row => row.week !== week), item] });
    }
  }

  return <div className="space-y-4 text-slate-100">
    <section className={panel + " border-emerald-600/50"}>
      <h2 className="text-sm font-semibold text-emerald-300">Work on this next</h2>
      <p className="my-2 text-xl font-semibold">{next?.title ?? "Choose one ready action"}</p>
      <p className={caption}>{next
        ? [doc.projects.find(row => row.id === next.projectId)?.title, next.priority + " priority", next.due].filter(Boolean).join(" · ")
        : "Create a project and add a small action with a clear finish line."}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {next && <button className={primary} onClick={() => edit({ kind: "action", id: next.id })}>Open action</button>}
        <button className={button} onClick={() => edit({ kind: "project" })}>New project</button>
        {doc.projects.length > 0 && <button className={button} onClick={() => edit({ kind: "action" })}>New action</button>}
      </div>
    </section>
    {notice && <p role="status" className="text-sm text-emerald-300">{notice}</p>}
    {editor && <section className={panel} aria-label="Edit personal desk">
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 className="text-lg font-semibold">{{ project: "Project", action: "Action or milestone", idea: "New idea",
          review: "Weekly review", priorities: "Priorities" }[editor.kind]}</h2>
        <button className={button} disabled={busy} onClick={() => setEditor(null)}>Cancel</button>
      </div>
      <form key={editor.kind + ("id" in editor ? editor.id ?? "" : "")} onSubmit={submit}>
        <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
          {editor.kind === "priorities" && ["first", "second", "third"].map((name, i) =>
            <TextField key={name} name={name} label={"Priority " + (i + 1)} value={doc.priorities[i]} />)}
          {editor.kind === "project" && <>
            <TextField name="title" label="Project title" value={editingProject?.title} required />
            <SelectField name="track" label="Track" value={editingProject?.track}>{tracks.map(option)}</SelectField>
            <SelectField name="status" label="Status" value={editingProject?.status}>{projectStates.map(option)}</SelectField>
            <TextField name="due" label="Deadline" type="date" value={editingProject?.due} />
            <Notes name="definitionOfDone" label="Definition of done" value={editingProject?.definitionOfDone} required />
          </>}
          {editor.kind === "action" && <>
            <TextField name="title" label="Action title" value={editingAction?.title} required />
            <SelectField name="projectId" label="Project" value={editingAction?.projectId ?? editor.projectId}>
              {doc.projects.map(row => <option key={row.id} value={row.id}>{row.title}</option>)}
            </SelectField>
            <SelectField name="type" label="Type" value={editingAction?.type}>{actionTypes.map(option)}</SelectField>
            <SelectField name="priority" label="Priority" value={editingAction?.priority ?? "Medium"}>{priorities.map(option)}</SelectField>
            <SelectField name="status" label="Status" value={editingAction?.status}>{actionStates.map(option)}</SelectField>
            <TextField name="due" label="Deadline" type="date" value={editingAction?.due} />
            <label className="grid gap-1 text-sm">Depends on
              <select className={field} name="dependsOn" defaultValue={editingAction?.dependsOn ?? ""}>
                <option value="">None</option>{doc.actions.filter(row => row.id !== editor.id)
                  .map(row => <option key={row.id} value={row.id}>{row.title}</option>)}
              </select>
            </label>
            <Notes name="criteria" label="Completion criteria" value={editingAction?.criteria} required />
            <Notes name="blocker" label="Blocker and next step" value={editingAction?.blocker} />
            <Notes name="evidence" label="Completion evidence" value={editingAction?.evidence} />
          </>}
          {editor.kind === "idea" && <>
            <TextField name="title" label="Idea" required />
            <SelectField name="track" label="Track">{tracks.map(option)}</SelectField>
            <Notes name="rationale" label="Why it matters" required />
          </>}
          {editor.kind === "review" && prompts.map(([key, label]) =>
            <Notes key={key} name={key} label={label} value={weekly?.[key]} required={key === "outcome"} />)}
          {problem && <p role="alert" className="text-sm text-rose-300 sm:col-span-2">{problem}</p>}
          <div><button className={primary} type="submit">{busy ? "Saving…" : "Save"}</button></div>
        </fieldset>
      </form>
    </section>}
    <div className="grid gap-4 xl:grid-cols-2">
      <section className={panel}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">Top priorities</h2>
          <button className={button} onClick={() => edit({ kind: "priorities" })}>Edit priorities</button>
        </div>
        {doc.priorities.length ? <ol className="mt-3 list-decimal space-y-1 pl-5">
          {doc.priorities.map((value, i) => <li key={i}>{value}</li>)}</ol>
          : <p className={"mt-2 " + caption}>Add up to three priorities.</p>}
      </section>
      <section className={panel}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">Weekly outcome</h2>
          <button className={button} onClick={() => edit({ kind: "review" })}>{weekly ? "Edit review" : "Start review"}</button>
        </div>
        <p className={"mt-2 " + caption}>{weekly?.outcome ?? "Choose one result for the coming week."}</p>
      </section>
      <section className={panel}>
        <h2 className="font-semibold">Projects</h2>
        {doc.projects.length === 0 && <p className={"mt-2 " + caption}>No projects yet.</p>}
        {doc.projects.map(row => {
          const actions = doc.actions.filter(item => item.projectId === row.id);
          const done = actions.filter(item => completed.has(item.id)).length;
          return <article key={row.id} className="mt-3 space-y-1 border-t border-slate-700 pt-3">
            <h3 className="font-semibold break-words">{row.title}</h3>
            <p className={caption}>{[row.track, row.status, row.due].filter(Boolean).join(" · ")}</p>
            <p className={caption}>Done when {row.definitionOfDone}</p>
            <p className={caption}>{done} of {actions.length} actions complete</p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button className={button} onClick={() => edit({ kind: "project", id: row.id })}>Edit project</button>
              {row.status !== "Done" && <button className={button} onClick={() => edit({ kind: "action", projectId: row.id })}>Add action</button>}
            </div>
          </article>;
        })}
      </section>
      <section className={panel}>
        <h2 className="font-semibold">Actions and deadlines</h2>
        <p className={"mt-1 " + caption}>{overdue.length} overdue · {waiting.length} blocked or waiting</p>
        {doc.actions.length === 0 && <p className={"mt-2 " + caption}>No actions yet.</p>}
        {doc.actions.map(row => <article key={row.id} className="mt-3 flex flex-wrap items-start justify-between gap-2 border-t border-slate-700 pt-3">
          <div className="min-w-0">
            <h3 className="break-words font-semibold">{row.title}</h3>
            <p className={caption}>{[row.type, waiting.includes(row) && row.status === "Ready" ? "Waiting on prerequisite" : row.status,
              row.priority, row.due].filter(Boolean).join(" · ")}</p>
            {row.blocker && <p className={caption}>{row.blocker}</p>}
          </div>
          <button className={button} onClick={() => edit({ kind: "action", id: row.id })}>Edit action</button>
        </article>)}
      </section>
      <section className={panel}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">Ideas backlog</h2>
          <button className={button} onClick={() => edit({ kind: "idea" })}>New idea</button>
        </div>
        {doc.ideas.length === 0 && <p className={"mt-2 " + caption}>Park opportunities here for a later review.</p>}
        {doc.ideas.map(row => <article key={row.id} className="mt-3 border-t border-slate-700 pt-3">
          <h3 className="font-semibold break-words">{row.title}</h3>
          <p className={caption}>{row.track} · {row.rationale}</p>
        </article>)}
      </section>
    </div>
  </div>;
}
