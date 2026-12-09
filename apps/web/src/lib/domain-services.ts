import "server-only";
import {
  FUTURE_MODULE_BLUEPRINTS,
  getTenantOverview,
  listAgents,
  listApprovals,
  listAuditLogs,
  listDepartments,
  listRolesAndPermissions,
  listTasks,
  listTenantMembers,
  type ActorPrincipal,
} from "@shadowroot/core";
import { getServerServices } from "./server-services";

export async function loadDashboardOverviewData(actor: ActorPrincipal) {
  const { dbHandle } = getServerServices();
  const [tenant, departments, agents, tasks, approvals, auditLogs] =
    await Promise.all([
      getTenantOverview(dbHandle.db, actor),
      listDepartments(dbHandle.db, actor),
      listAgents(dbHandle.db, actor),
      listTasks(dbHandle.db, actor),
      listApprovals(dbHandle.db, actor),
      listAuditLogs(dbHandle.db, actor, { limit: 10 }).catch(() => []),
    ]);

  return {
    tenant,
    counts: {
      departments: departments.filter((d) => d.status === "ACTIVE").length,
      agents: agents.length,
      activeTasks: tasks.filter(
        (t) => t.status !== "COMPLETED" && t.status !== "CANCELLED"
      ).length,
      pendingApprovals: approvals.filter((a) => a.status === "PENDING").length,
    },
    recentTasks: tasks.slice(0, 6),
    recentAuditLogs: auditLogs.slice(0, 8),
    departments: departments.filter((d) => d.status === "ACTIVE"),
    agents,
  };
}

export async function loadDepartmentsPageData(actor: ActorPrincipal) {
  const { dbHandle } = getServerServices();
  const [departments, members] = await Promise.all([
    listDepartments(dbHandle.db, actor),
    listTenantMembers(dbHandle.db, actor).catch(() => []),
  ]);
  return { departments, members };
}

export async function loadAgentsPageData(actor: ActorPrincipal) {
  const { dbHandle } = getServerServices();
  const [agents, departments, members, rbac] = await Promise.all([
    listAgents(dbHandle.db, actor),
    listDepartments(dbHandle.db, actor),
    listTenantMembers(dbHandle.db, actor).catch(() => []),
    listRolesAndPermissions(dbHandle.db, actor).catch(() => ({
      catalog: [],
      customRoles: [],
      assignments: [],
    })),
  ]);
  return { agents, departments, members, permissionsCatalog: rbac.catalog };
}

export async function loadTasksPageData(actor: ActorPrincipal) {
  const { dbHandle } = getServerServices();
  const [tasks, departments, agents, members] = await Promise.all([
    listTasks(dbHandle.db, actor),
    listDepartments(dbHandle.db, actor),
    listAgents(dbHandle.db, actor),
    listTenantMembers(dbHandle.db, actor).catch(() => []),
  ]);
  return { tasks, departments, agents, members };
}

export async function loadApprovalsPageData(actor: ActorPrincipal) {
  const { dbHandle } = getServerServices();
  const approvals = await listApprovals(dbHandle.db, actor);
  return { approvals };
}

export async function loadAdministrationData(actor: ActorPrincipal) {
  const { dbHandle } = getServerServices();
  const [tenant, members, rbac, auditLogs] = await Promise.all([
    getTenantOverview(dbHandle.db, actor),
    listTenantMembers(dbHandle.db, actor).catch(() => []),
    listRolesAndPermissions(dbHandle.db, actor).catch(() => ({
      catalog: [],
      customRoles: [],
      assignments: [],
    })),
    listAuditLogs(dbHandle.db, actor, { limit: 40 }).catch(() => []),
  ]);

  return { tenant, members, rbac, auditLogs };
}

export function getFutureBlueprintBySlug(slug: string) {
  return FUTURE_MODULE_BLUEPRINTS.find((b) => b.slug === slug) ?? null;
}
