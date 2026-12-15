import "server-only";
import {
  FUTURE_MODULE_BLUEPRINTS,
  getTenantOverview,
  listAgents,
  listApprovals,
  listAuditLogs,
  listClients,
  listDepartments,
  listEngineeringReleases,
  listEngineeringRepositories,
  listEvidenceObjects,
  listGeneratedReports,
  listKnowledgeDocuments,
  listProjects,
  listRolesAndPermissions,
  listSecurityEngagements,
  listSecurityFindings,
  listTasks,
  listTenantIntegrations,
  listTenantMembers,
  listWorkflowRuns,
  type ActorPrincipal,
} from "@shadowroot/core";
import { getServerDatabase, getServerServices } from "./server-services";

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

export async function loadClientsPageData(actor: ActorPrincipal) {
  const { dbHandle } = getServerDatabase();
  const [clients, projects] = await Promise.all([
    listClients(dbHandle.db, actor),
    listProjects(dbHandle.db, actor).catch(() => []),
  ]);
  return { clients, projects };
}

export async function loadProjectsPageData(actor: ActorPrincipal) {
  const { dbHandle } = getServerDatabase();
  const [projects, clients, departments] = await Promise.all([
    listProjects(dbHandle.db, actor),
    listClients(dbHandle.db, actor).catch(() => []),
    listDepartments(dbHandle.db, actor).catch(() => []),
  ]);
  return { projects, clients, departments };
}

export async function loadSecurityCentrePageData(actor: ActorPrincipal) {
  const { dbHandle } = getServerDatabase();
  const [engagements, findings, evidence, clients, projects] = await Promise.all([
    listSecurityEngagements(dbHandle.db, actor),
    listSecurityFindings(dbHandle.db, actor),
    listEvidenceObjects(dbHandle.db, actor).catch(() => []),
    listClients(dbHandle.db, actor).catch(() => []),
    listProjects(dbHandle.db, actor).catch(() => []),
  ]);
  return { engagements, findings, evidence, clients, projects };
}

export async function loadCommandCentrePageData(actor: ActorPrincipal) {
  const { dbHandle } = getServerDatabase();
  const [agents, workflowRuns, approvals, tasks, projects] = await Promise.all([
    listAgents(dbHandle.db, actor),
    listWorkflowRuns(dbHandle.db, actor),
    listApprovals(dbHandle.db, actor).catch(() => []),
    listTasks(dbHandle.db, actor).catch(() => []),
    listProjects(dbHandle.db, actor).catch(() => []),
  ]);
  return { agents, workflowRuns, approvals, tasks, projects };
}

export async function loadKnowledgePageData(actor: ActorPrincipal) {
  const { dbHandle } = getServerDatabase();
  const [documents, departments, projects] = await Promise.all([
    listKnowledgeDocuments(dbHandle.db, actor),
    listDepartments(dbHandle.db, actor).catch(() => []),
    listProjects(dbHandle.db, actor).catch(() => []),
  ]);
  return { documents, departments, projects };
}

export async function loadEngineeringPageData(actor: ActorPrincipal) {
  const { dbHandle } = getServerDatabase();
  const [repositories, releases, departments, projects] = await Promise.all([
    listEngineeringRepositories(dbHandle.db, actor),
    listEngineeringReleases(dbHandle.db, actor),
    listDepartments(dbHandle.db, actor).catch(() => []),
    listProjects(dbHandle.db, actor).catch(() => []),
  ]);
  return { repositories, releases, departments, projects };
}

export async function loadReportsPageData(actor: ActorPrincipal) {
  const { dbHandle } = getServerDatabase();
  const [reports, tenant] = await Promise.all([
    listGeneratedReports(dbHandle.db, actor),
    getTenantOverview(dbHandle.db, actor),
  ]);
  return { reports, tenant };
}

export async function loadIntegrationsPageData(actor: ActorPrincipal) {
  const { dbHandle } = getServerDatabase();
  const [integrations, tenant] = await Promise.all([
    listTenantIntegrations(dbHandle.db, actor, (envKey) =>
      Boolean(process.env[envKey] && process.env[envKey]!.trim().length > 0)
    ),
    getTenantOverview(dbHandle.db, actor),
  ]);
  return { integrations, tenant };
}
