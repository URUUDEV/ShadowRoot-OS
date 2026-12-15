"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Badge, EmptyState, Panel } from "@/components/ui/primitives";

interface RepoRow {
  id: string;
  repoCode: string;
  name: string;
  repoUrl: string;
  defaultBranch: string;
  projectKey: string | null;
  departmentCode: string | null;
  tier: string;
  ciStatus: string;
  securityGateStatus: string;
  protectedProdBranch: boolean;
  lastCommitSha: string | null;
}

interface ReleaseRow {
  id: string;
  repoCode: string;
  repoName: string;
  releaseTag: string;
  targetEnvironment: string;
  commitSha: string;
  status: string;
  checksPassed: boolean;
  secretScanPassed: boolean;
  approvalRequestId: string | null;
  approvalStatus: string | null;
  summary: string;
}

interface DepartmentOption {
  id: string;
  code: string;
  name: string;
}

interface ProjectOption {
  id: string;
  projectKey: string;
  name: string;
}

const REPO_TIERS = [
  "CORE_PLATFORM",
  "CLIENT_DELIVERY",
  "SECURITY_TOOLING",
  "INFRASTRUCTURE",
] as const;

const CI_STATUSES = ["PASSING", "FAILING", "DEGRADED", "PENDING"] as const;
const SEC_GATES = ["VERIFIED", "REVIEW_REQUIRED", "BLOCKED"] as const;
const ENVIRONMENTS = ["DEVELOPMENT", "STAGING", "PRODUCTION"] as const;

function ciTone(s: string): "emerald" | "rose" | "amber" | "neutral" {
  if (s === "PASSING") return "emerald";
  if (s === "FAILING") return "rose";
  if (s === "DEGRADED") return "amber";
  return "neutral";
}

function gateTone(s: string): "emerald" | "amber" | "rose" {
  if (s === "VERIFIED") return "emerald";
  if (s === "BLOCKED") return "rose";
  return "amber";
}

function releaseTone(
  s: string
): "emerald" | "blue" | "amber" | "rose" | "neutral" {
  if (s === "DEPLOYED") return "emerald";
  if (s === "AWAITING_APPROVAL") return "amber";
  if (s === "ROLLED_BACK") return "rose";
  if (s === "VERIFYING" || s === "APPROVED") return "blue";
  return "neutral";
}

export function EngineeringManager({
  initialRepositories,
  initialReleases,
  departments,
  projects,
  canWrite,
  canPromoteRelease,
  sessionAal,
}: {
  initialRepositories: RepoRow[];
  initialReleases: ReleaseRow[];
  departments: DepartmentOption[];
  projects: ProjectOption[];
  canWrite: boolean;
  canPromoteRelease: boolean;
  sessionAal: "aal1" | "aal2";
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Repo registration state
  const [repoCode, setRepoCode] = useState("");
  const [repoName, setRepoName] = useState("");
  const [repoUrl, setRepoUrl] = useState("");
  const [defaultBranch, setDefaultBranch] = useState("main");
  const [tier, setTier] =
    useState<(typeof REPO_TIERS)[number]>("CORE_PLATFORM");
  const [departmentId, setDepartmentId] = useState("");
  const [projectId, setProjectId] = useState("");

  // Release registration state
  const [releaseRepoId, setReleaseRepoId] = useState(
    initialRepositories[0]?.id ?? ""
  );
  const [releaseTag, setReleaseTag] = useState("");
  const [targetEnvironment, setTargetEnvironment] =
    useState<(typeof ENVIRONMENTS)[number]>("STAGING");
  const [commitSha, setCommitSha] = useState("");
  const [checksPassed, setChecksPassed] = useState(true);
  const [secretScanPassed, setSecretScanPassed] = useState(true);
  const [releaseSummary, setReleaseSummary] = useState("");

  async function handleCreateRepo(e: FormEvent) {
    e.preventDefault();
    setBusy("repo");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/engineering/repositories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repoCode: repoCode.trim().toUpperCase(),
          name: repoName.trim(),
          repoUrl: repoUrl.trim(),
          defaultBranch: defaultBranch.trim(),
          tier,
          departmentId: departmentId || undefined,
          projectId: projectId || undefined,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to register repository.");
        return;
      }
      setRepoCode("");
      setRepoName("");
      setRepoUrl("");
      setNotice("Engineering repository registered.");
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function handleUpdatePosture(
    repositoryId: string,
    patch: { ciStatus?: string; securityGateStatus?: string }
  ) {
    setBusy(repositoryId);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/engineering/repositories/${repositoryId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        }
      );
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to update repository posture.");
        return;
      }
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function handleCreateRelease(e: FormEvent) {
    e.preventDefault();
    setBusy("release");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/engineering/releases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repositoryId: releaseRepoId,
          releaseTag: releaseTag.trim(),
          targetEnvironment,
          commitSha: commitSha.trim(),
          checksPassed,
          secretScanPassed,
          summary: releaseSummary.trim(),
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        release?: { status: string; releaseTag: string };
      };
      if (!res.ok) {
        setError(json.error ?? "Failed to stage release candidate.");
        return;
      }
      setReleaseTag("");
      setCommitSha("");
      setReleaseSummary("");
      setNotice(
        json.release?.status === "AWAITING_APPROVAL"
          ? `Production release ${json.release.releaseTag} staged and parked behind AAL2 human approval.`
          : `Release ${json.release?.releaseTag ?? ""} staged (${json.release?.status ?? "VERIFYING"}).`
      );
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function handleReleaseAction(
    releaseId: string,
    status: "DEPLOYED" | "ROLLED_BACK"
  ) {
    setBusy(releaseId);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/engineering/releases/${releaseId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to update release state.");
        return;
      }
      setNotice(`Release transitioned to ${status}.`);
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/40 bg-rose-950/50 p-3 text-xs text-rose-200"
        >
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-[#00D9A0]/40 bg-[#00D9A0]/10 p-3 text-xs text-[#00D9A0]">
          {notice}
        </div>
      )}

      {/* Repositories */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Panel
            title="Governed Code Repositories & CI Posture"
            subtitle={`${initialRepositories.length} tracked repositories · protected production branches & security gates`}
          >
            {initialRepositories.length === 0 ? (
              <EmptyState
                title="No repositories registered"
                description="Register Shadowroot platform or client delivery repositories to track CI posture and release gates."
              />
            ) : (
              <div className="space-y-3">
                {initialRepositories.map((repo) => (
                  <div
                    key={repo.id}
                    className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-[#26313D] bg-[#080B10] p-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-[#38BDF8]">
                          {repo.repoCode}
                        </span>
                        <a
                          href={repo.repoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm font-semibold text-[#E8EDF2] hover:text-[#38BDF8]"
                        >
                          {repo.name}
                        </a>
                        <Badge tone={ciTone(repo.ciStatus)}>
                          CI: {repo.ciStatus}
                        </Badge>
                        <Badge tone={gateTone(repo.securityGateStatus)}>
                          Gate: {repo.securityGateStatus}
                        </Badge>
                        {repo.protectedProdBranch && (
                          <Badge tone="neutral">Protected Main</Badge>
                        )}
                      </div>
                      <p className="font-mono text-[11px] text-slate-400">
                        Branch: {repo.defaultBranch} · Tier: {repo.tier} · Dept:{" "}
                        {repo.departmentCode ?? "ENG"} · Project:{" "}
                        {repo.projectKey ?? "Platform"}
                        {repo.lastCommitSha
                          ? ` · SHA ${repo.lastCommitSha.slice(0, 8)}`
                          : ""}
                      </p>
                    </div>

                    {canWrite && (
                      <div className="flex items-center gap-2 text-xs">
                        <select
                          aria-label={`CI status for ${repo.repoCode}`}
                          disabled={busy === repo.id}
                          value={repo.ciStatus}
                          onChange={(e) =>
                            void handleUpdatePosture(repo.id, {
                              ciStatus: e.target.value,
                            })
                          }
                          className="rounded-lg border border-[#26313D] bg-[#121820] px-2 py-1.5 text-[#E8EDF2]"
                        >
                          {CI_STATUSES.map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                        <select
                          aria-label={`Security gate for ${repo.repoCode}`}
                          disabled={busy === repo.id}
                          value={repo.securityGateStatus}
                          onChange={(e) =>
                            void handleUpdatePosture(repo.id, {
                              securityGateStatus: e.target.value,
                            })
                          }
                          className="rounded-lg border border-[#26313D] bg-[#121820] px-2 py-1.5 text-[#E8EDF2]"
                        >
                          {SEC_GATES.map((g) => (
                            <option key={g}>{g}</option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>

        <Panel
          title="Register Repository"
          subtitle="Link source control repository to SDLC & security gates"
        >
          {!canWrite ? (
            <p className="text-xs text-slate-400">
              Requires <code className="text-[#38BDF8]">engineering:write</code>.
            </p>
          ) : (
            <form
              onSubmit={(e) => void handleCreateRepo(e)}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="mb-1 block text-slate-300">Repo Code</label>
                <input
                  required
                  value={repoCode}
                  onChange={(e) => setRepoCode(e.target.value)}
                  placeholder="REPO-SHADOWROOT-OS"
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 font-mono text-[#E8EDF2]"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-300">Name</label>
                <input
                  required
                  value={repoName}
                  onChange={(e) => setRepoName(e.target.value)}
                  placeholder="Shadowroot OS Monorepo"
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-[#E8EDF2]"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-300">HTTPS URL</label>
                <input
                  type="url"
                  required
                  value={repoUrl}
                  onChange={(e) => setRepoUrl(e.target.value)}
                  placeholder="https://github.com/URUUDEV/ShadowRoot-OS"
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-[#E8EDF2]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-slate-300">Branch</label>
                  <input
                    required
                    value={defaultBranch}
                    onChange={(e) => setDefaultBranch(e.target.value)}
                    className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 font-mono text-[#E8EDF2]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">Tier</label>
                  <select
                    value={tier}
                    onChange={(e) =>
                      setTier(e.target.value as (typeof REPO_TIERS)[number])
                    }
                    className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 text-[#E8EDF2]"
                  >
                    {REPO_TIERS.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-slate-300">Department</label>
                  <select
                    value={departmentId}
                    onChange={(e) => setDepartmentId(e.target.value)}
                    className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 text-[#E8EDF2]"
                  >
                    <option value="">Global</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">Project</label>
                  <select
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 text-[#E8EDF2]"
                  >
                    <option value="">Platform</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.projectKey}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                type="submit"
                disabled={busy === "repo"}
                className="w-full rounded-lg bg-[#00D9A0] px-4 py-2 text-xs font-semibold text-[#080B10] hover:bg-[#00D9A0]/90 disabled:opacity-50"
              >
                {busy === "repo" ? "Registering..." : "Register Repository"}
              </button>
            </form>
          )}
        </Panel>
      </div>

      {/* Release Gate Ledger + Stage Release */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Panel
            title="Release Gates & Production Approval Ledger"
            subtitle="PRODUCTION releases automatically enforce human AAL2 sign-off plus passing CI and secret scans before DEPLOYED."
          >
            {initialReleases.length === 0 ? (
              <EmptyState
                title="No releases staged"
                description="Stage a release candidate on the right to track verification checks and human production approvals."
              />
            ) : (
              <div className="space-y-3">
                {initialReleases.map((rel) => {
                  const prodBlocked =
                    rel.targetEnvironment === "PRODUCTION" &&
                    rel.approvalStatus !== "APPROVED";
                  return (
                    <div
                      key={rel.id}
                      className="rounded-lg border border-[#26313D] bg-[#080B10] p-4 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={releaseTone(rel.status)}>
                            {rel.status}
                          </Badge>
                          <span className="font-mono font-semibold text-[#E8EDF2]">
                            {rel.repoCode} · {rel.releaseTag}
                          </span>
                          <Badge
                            tone={
                              rel.targetEnvironment === "PRODUCTION"
                                ? "rose"
                                : "blue"
                            }
                          >
                            {rel.targetEnvironment}
                          </Badge>
                          <span className="font-mono text-[11px] text-slate-400">
                            SHA {rel.commitSha.slice(0, 8)}
                          </span>
                        </div>

                        {canPromoteRelease && (
                          <div className="flex items-center gap-2">
                            {rel.status !== "DEPLOYED" && (
                              <button
                                type="button"
                                disabled={
                                  busy === rel.id ||
                                  sessionAal !== "aal2" ||
                                  prodBlocked ||
                                  !rel.checksPassed ||
                                  !rel.secretScanPassed
                                }
                                onClick={() =>
                                  void handleReleaseAction(rel.id, "DEPLOYED")
                                }
                                className="rounded bg-[#00D9A0] px-3 py-1 font-semibold text-[#080B10] hover:bg-[#00D9A0]/90 disabled:opacity-40"
                              >
                                {sessionAal !== "aal2"
                                  ? "AAL2 Required"
                                  : prodBlocked
                                    ? "Awaiting Approval"
                                    : "Mark Deployed"}
                              </button>
                            )}
                            {rel.status === "DEPLOYED" && (
                              <button
                                type="button"
                                disabled={
                                  busy === rel.id || sessionAal !== "aal2"
                                }
                                onClick={() =>
                                  void handleReleaseAction(rel.id, "ROLLED_BACK")
                                }
                                className="rounded border border-rose-500/40 px-2.5 py-1 text-rose-200 hover:bg-rose-950/40 disabled:opacity-40"
                              >
                                Roll Back
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <p className="mt-2 text-slate-300">{rel.summary}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-400">
                        <span>
                          CI Checks: {rel.checksPassed ? "PASS" : "FAIL"}
                        </span>
                        <span>
                          Secret Scan: {rel.secretScanPassed ? "PASS" : "FAIL"}
                        </span>
                        {rel.targetEnvironment === "PRODUCTION" && (
                          <span>
                            Human Gate: {rel.approvalStatus ?? "PENDING"}{" "}
                            {rel.approvalStatus !== "APPROVED" && (
                              <Link
                                href="/dashboard/approvals"
                                className="ml-1 text-[#38BDF8] underline"
                              >
                                Open Approvals →
                              </Link>
                            )}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>
        </div>

        <Panel
          title="Stage Release Candidate"
          subtitle="PRODUCTION targets create an AAL2 approval gate automatically"
        >
          {!canWrite || initialRepositories.length === 0 ? (
            <p className="text-xs text-slate-400">
              {initialRepositories.length === 0
                ? "Register a repository first."
                : "Requires engineering:write permission."}
            </p>
          ) : (
            <form
              onSubmit={(e) => void handleCreateRelease(e)}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="mb-1 block text-slate-300">Repository</label>
                <select
                  required
                  value={releaseRepoId}
                  onChange={(e) => setReleaseRepoId(e.target.value)}
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 text-[#E8EDF2]"
                >
                  {initialRepositories.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.repoCode} — {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-slate-300">Tag</label>
                  <input
                    required
                    value={releaseTag}
                    onChange={(e) => setReleaseTag(e.target.value)}
                    placeholder="v0.3.0"
                    className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 font-mono text-[#E8EDF2]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">Target</label>
                  <select
                    value={targetEnvironment}
                    onChange={(e) =>
                      setTargetEnvironment(
                        e.target.value as (typeof ENVIRONMENTS)[number]
                      )
                    }
                    className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-2.5 py-2 text-[#E8EDF2]"
                  >
                    {ENVIRONMENTS.map((env) => (
                      <option key={env}>{env}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-slate-300">Commit SHA</label>
                <input
                  required
                  pattern="[a-fA-F0-9]{7,40}"
                  value={commitSha}
                  onChange={(e) => setCommitSha(e.target.value)}
                  placeholder="9537b8f"
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 font-mono text-[#E8EDF2]"
                />
              </div>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-2 text-slate-300">
                  <input
                    type="checkbox"
                    checked={checksPassed}
                    onChange={(e) => setChecksPassed(e.target.checked)}
                  />
                  CI Checks Passed
                </label>
                <label className="flex items-center gap-2 text-slate-300">
                  <input
                    type="checkbox"
                    checked={secretScanPassed}
                    onChange={(e) => setSecretScanPassed(e.target.checked)}
                  />
                  Secret Scan Passed
                </label>
              </div>
              <div>
                <label className="mb-1 block text-slate-300">
                  Release Summary
                </label>
                <textarea
                  required
                  minLength={5}
                  rows={3}
                  value={releaseSummary}
                  onChange={(e) => setReleaseSummary(e.target.value)}
                  placeholder="Sprint 3 Knowledge pgvector search & Engineering release gates."
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-[#E8EDF2]"
                />
              </div>
              <button
                type="submit"
                disabled={busy === "release"}
                className="w-full rounded-lg bg-[#38BDF8] px-4 py-2 text-xs font-semibold text-[#080B10] hover:bg-[#38BDF8]/90 disabled:opacity-50"
              >
                {busy === "release" ? "Staging..." : "Stage Release Candidate"}
              </button>
            </form>
          )}
        </Panel>
      </div>
    </div>
  );
}
