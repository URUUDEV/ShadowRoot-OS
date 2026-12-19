import { WorkspaceEnrollment } from "@/components/dashboard/workspace-enrollment";
import { TenantSecurityControls } from "@/components/dashboard/admin-settings";
import { MfaEnrollmentPanel } from "@/components/dashboard/mfa-enrollment-panel";
import { Badge, EmptyState, PageHeader, Panel } from "@/components/ui/primitives";
import {
  resolveAuthenticatedSession,
  sessionToActorPrincipal,
} from "@/lib/auth-session";
import { loadAdministrationData } from "@/lib/domain-services";

export default async function AdministrationPage() {
  const session = await resolveAuthenticatedSession();
  const actor = sessionToActorPrincipal(session);
  const { tenant, members, rbac, auditLogs } = await loadAdministrationData(actor);

  const canManage = session.role === "owner" || session.role === "admin";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Platform Governance"
        title="Administration, RBAC & Audit Logs"
        description="Manage tenant security posture, role permissions catalog, memberships, and inspect immutable audit logs."
      />

      <MfaEnrollmentPanel currentAal={session.aal} />
      {canManage && <WorkspaceEnrollment tenantId={session.activeTenantId} canEnroll={session.aal === "aal2"} />}

      <TenantSecurityControls
        initialMfaRequired={tenant.mfaRequiredForPrivileged}
        initialAllowExternalAi={tenant.allowExternalAiSecurityData}
        canManage={canManage}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="Tenant Memberships"
          subtitle="Users authorized for this tenant"
        >
          {members.length === 0 ? (
            <EmptyState
              title="Membership list restricted or empty"
              description="Requires memberships:read permission."
            />
          ) : (
            <ul className="divide-y divide-slate-800/70 text-xs">
              {members.map((m) => (
                <li
                  key={m.membershipId}
                  className="flex items-center justify-between py-2.5"
                >
                  <div>
                    <p className="font-medium text-slate-100">
                      {m.fullName ?? m.email ?? m.userId}
                    </p>
                    <p className="text-slate-400">{m.email ?? m.userId}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone="blue">{m.role}</Badge>
                    <Badge tone={m.mfaEnrolled ? "emerald" : "amber"}>
                      {m.mfaEnrolled ? "MFA" : "No MFA"}
                    </Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="RBAC Permissions Catalog"
          subtitle={`${rbac.catalog.length} system permissions · ${rbac.customRoles.length} custom roles`}
        >
          {rbac.catalog.length === 0 ? (
            <EmptyState
              title="Permissions catalog unavailable"
              description="Requires roles:read permission."
            />
          ) : (
            <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1 text-xs">
              {rbac.catalog.map((perm) => (
                <div
                  key={perm.id}
                  className="flex items-center justify-between rounded border border-slate-800/80 bg-[#070b12] px-3 py-2"
                >
                  <div>
                    <span className="font-mono text-cyan-400">{perm.key}</span>
                    <p className="text-[11px] text-slate-400">
                      {perm.description}
                    </p>
                  </div>
                  {perm.requiresMfa && <Badge tone="amber">AAL2</Badge>}
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <Panel
        title="Immutable Audit Log"
        subtitle="Append-only PostgreSQL audit ledger (DELETE/UPDATE revoked from application roles)"
      >
        {auditLogs.length === 0 ? (
          <EmptyState
            title="No audit events found"
            description="Audit records appear as mutations are executed or require audit:read."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="pb-2.5 font-medium">Event</th>
                  <th className="pb-2.5 font-medium">Actor</th>
                  <th className="pb-2.5 font-medium">Target</th>
                  <th className="pb-2.5 font-medium">Severity</th>
                  <th className="pb-2.5 font-medium">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 font-mono text-cyan-400">
                      {log.eventType}
                    </td>
                    <td className="py-2.5 text-slate-300">
                      {log.actorType}: {log.actorId.slice(0, 12)}
                    </td>
                    <td className="py-2.5 text-slate-400">{log.targetType}</td>
                    <td className="py-2.5">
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
                    </td>
                    <td className="py-2.5 font-mono text-[11px] text-slate-400">
                      {new Date(log.createdAt).toISOString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
