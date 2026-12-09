import Link from "next/link";
import CountUp from "@/components/react-bits/count-up";
import StatusMark from "@/components/react-bits/status-mark";
import {
  Badge,
  EmptyState,
  PageHeader,
  Panel,
  StatusIndicator,
} from "@/components/ui/primitives";
import { SpotlightCard } from "@/components/ui/spotlight-card";
import { IntelligenceNetwork } from "@/components/visuals/intelligence-network";
import { SecurityRadar } from "@/components/visuals/security-radar";
import {
  resolveAuthenticatedSession,
  sessionToActorPrincipal,
} from "@/lib/auth-session";
import { loadDashboardOverviewData } from "@/lib/domain-services";

export default async function DashboardOverviewPage() {
  const session = await resolveAuthenticatedSession();
  const actor = sessionToActorPrincipal(session);
  const data = await loadDashboardOverviewData(actor);

  const kpis = [
    {
      label: "Active Departments",
      value: data.counts.departments,
      href: "/dashboard/departments",
      accent: "text-[#38BDF8]",
    },
    {
      label: "Registered AI Agents",
      value: data.counts.agents,
      href: "/dashboard/ai-workforce",
      accent: "text-[#00D9A0]",
    },
    {
      label: "Open Tasks",
      value: data.counts.activeTasks,
      href: "/dashboard/tasks",
      accent: "text-[#E8EDF2]",
    },
    {
      label: "Pending Approvals",
      value: data.counts.pendingApprovals,
      href: "/dashboard/approvals",
      accent:
        data.counts.pendingApprovals > 0
          ? "text-amber-300"
          : "text-[#00D9A0]",
    },
  ];

  const anyAgentActive = data.agents.some((a) => a.isRuntimeEnabled);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Command Centre"
        title={`${data.tenant.name} — Operational Overview`}
        description="Live tenant-scoped telemetry queried directly from Managed PostgreSQL under FORCE Row-Level Security."
        actions={
          <div className="flex items-center gap-2">
            <StatusMark
              status={data.tenant.mfaRequiredForPrivileged ? "done" : "pending"}
              doneColor="#00D9A0"
              color="#38BDF8"
              size={16}
            />
            <StatusIndicator
              label={
                data.tenant.mfaRequiredForPrivileged
                  ? "Privileged MFA Enforced"
                  : "MFA Optional"
              }
              tone={data.tenant.mfaRequiredForPrivileged ? "emerald" : "amber"}
              pulse={data.tenant.mfaRequiredForPrivileged}
            />
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((kpi) => (
          <Link key={kpi.label} href={kpi.href} className="block">
            <SpotlightCard className="p-5">
              <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-slate-400">
                {kpi.label}
              </p>
              <p
                className={`mt-2 font-mono text-3xl font-semibold ${kpi.accent}`}
              >
                <CountUp
                  to={kpi.value}
                  duration={0.8}
                  easing="easeOut"
                  trigger="load"
                  className="tabular-nums"
                />
              </p>
            </SpotlightCard>
          </Link>
        ))}
      </div>

      {/* Live Intelligence Network & Security Posture Radar */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <Panel
            title="Intelligence Network"
            subtitle="Live tenant department topology and registered AI workforce state"
            action={
              <Link
                href="/dashboard/ai-workforce"
                className="font-mono text-[11px] text-[#38BDF8] hover:text-[#00D9A0]"
              >
                Manage registry
              </Link>
            }
          >
            <IntelligenceNetwork
              departments={data.departments}
              agents={data.agents}
            />
          </Panel>
        </div>

        <div className="lg:col-span-5">
          <Panel
            title="Security Posture Radar"
            subtitle="Real-time tenant enforcement status"
          >
            <SecurityRadar
              rlsEnforced
              mfaRequired={data.tenant.mfaRequiredForPrivileged}
              runtimeLocked={!anyAgentActive}
            />
          </Panel>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="Recent Operational Tasks"
          subtitle="Live records from public.tasks"
          action={
            <Link
              href="/dashboard/tasks"
              className="font-mono text-[11px] text-[#38BDF8] hover:text-[#00D9A0]"
            >
              Manage tasks
            </Link>
          }
        >
          {data.recentTasks.length === 0 ? (
            <EmptyState
              title="No tasks created yet"
              description="Create your first operational or security task in the Tasks module."
            />
          ) : (
            <ul className="divide-y divide-[#26313D]">
              {data.recentTasks.map((task) => (
                <li
                  key={task.id}
                  className="flex items-center justify-between gap-3 py-3 text-xs"
                >
                  <div>
                    <span className="font-mono text-[#38BDF8]">
                      {task.taskKey}
                    </span>
                    <span className="ml-2 font-medium text-[#E8EDF2]">
                      {task.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge
                      tone={
                        task.priority === "CRITICAL"
                          ? "rose"
                          : task.priority === "HIGH"
                            ? "amber"
                            : "neutral"
                      }
                    >
                      {task.priority}
                    </Badge>
                    <Badge tone="blue">{task.status}</Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="Recent Audit Trail"
          subtitle="Append-only security & governance events"
          action={
            <Link
              href="/dashboard/administration"
              className="font-mono text-[11px] text-[#38BDF8] hover:text-[#00D9A0]"
            >
              Full audit log
            </Link>
          }
        >
          {data.recentAuditLogs.length === 0 ? (
            <EmptyState
              title="No audit events recorded"
              description="Audit events appear automatically when departments, agents, tasks, or policies change."
            />
          ) : (
            <ul className="divide-y divide-[#26313D]">
              {data.recentAuditLogs.map((log) => (
                <li
                  key={log.id}
                  className="flex items-center justify-between gap-3 py-3 text-xs"
                >
                  <div>
                    <p className="font-mono text-[#E8EDF2]">{log.eventType}</p>
                    <p className="text-[11px] text-slate-400">
                      {log.targetType} · {log.actorType}
                    </p>
                  </div>
                  <Badge
                    tone={
                      log.severity === "CRITICAL"
                        ? "rose"
                        : log.severity === "WARN"
                          ? "amber"
                          : "neutral"
                    }
                  >
                    {log.severity}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
