import {
  personalDeskAudit,
  personalOperatingDesks,
  tenantMemberships,
  withTenantContext,
  type ShadowrootDb,
  type ShadowrootTx,
} from "@shadowroot/db";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { ConflictError, ForbiddenError, ValidationError } from "../../errors.js";
import type { ActorPrincipal } from "../permissions/index.js";

export const PERSONAL_TRACKS = ["Shadowroot", "Virtual Ink", "Personal Finance"] as const;
const title = z.string().trim().min(1).max(160);
const notes = z.string().trim().max(700);
const date = z.union([z.literal(""), z.iso.date()]);
const track = z.enum(PERSONAL_TRACKS);

const project = z.object({
  id: z.uuid(), title, track,
  definitionOfDone: notes.min(1), due: date,
  status: z.enum(["Active", "On hold", "Done"]),
}).strict();
const action = z.object({
  id: z.uuid(), projectId: z.uuid(), title, criteria: notes.min(1), due: date,
  type: z.enum(["Action", "Milestone"]),
  priority: z.enum(["High", "Medium", "Low"]),
  status: z.enum(["Ready", "Blocked", "On hold", "Done"]),
  dependsOn: z.uuid().nullable(), blocker: notes, evidence: notes,
}).strict();
const idea = z.object({ id: z.uuid(), title, track, rationale: notes.min(1) }).strict();
const review = z.object({
  week: z.iso.date(), completed: notes, unfinished: notes, blockers: notes,
  learned: notes, financial: notes, outcome: notes.min(1), stop: notes,
}).strict();

const desk = z.object({
  priorities: z.array(title).max(3),
  projects: z.array(project).max(60),
  actions: z.array(action).max(200),
  ideas: z.array(idea).max(80),
  reviews: z.array(review).max(26),
}).strict();
export type PersonalDesk = z.infer<typeof desk>;

export interface PersonalDeskSnapshot {
  revision: number;
  document: PersonalDesk;
}

const saveInput = z.object({
  tenantId: z.uuid(), userId: z.uuid(),
  revision: z.number().int().min(0).max(2147483646), document: desk,
}).strict();

function byId<T extends { id: string }>(rows: T[]): Map<string, T> {
  const index = new Map(rows.map(row => [row.id, row]));
  if (index.size !== rows.length) throw new ValidationError("Record identifiers must be unique.");
  return index;
}

function validateDesk(document: PersonalDesk): void {
  const projects = byId(document.projects);
  const actions = byId(document.actions);
  byId(document.ideas);
  if (new Set(document.reviews.map(row => row.week)).size !== document.reviews.length) {
    throw new ValidationError("Save only one review per week.");
  }
  for (const task of actions.values()) {
    const parent = projects.get(task.projectId);
    if (!parent) throw new ValidationError("Every action must belong to a project.");
    if (task.status === "Blocked" && !task.blocker) throw new ValidationError("Describe what blocks the action.");
    const dependency = task.dependsOn ? actions.get(task.dependsOn) : undefined;
    if (task.dependsOn && !dependency) throw new ValidationError("The selected dependency is missing.");
    if (task.status === "Done" && (!task.evidence || task.blocker || (dependency && dependency.status !== "Done"))) {
      throw new ValidationError("Complete the prerequisite, clear the blocker and record evidence before marking an action done.");
    }
    const visited = new Set([task.id]);
    let cursor = dependency;
    while (cursor) {
      if (visited.has(cursor.id)) throw new ValidationError("Action dependencies cannot form a cycle.");
      visited.add(cursor.id);
      cursor = cursor.dependsOn ? actions.get(cursor.dependsOn) : undefined;
    }
  }
  for (const row of projects.values()) {
    if (row.status !== "Done") continue;
    const children = document.actions.filter(task => task.projectId === row.id);
    if (!children.length || children.some(task => task.status !== "Done")) {
      throw new ValidationError("Finish the project’s actions before closing it.");
    }
  }
}

async function personalContext<T>(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  run: (tx: ShadowrootTx, userId: string) => Promise<T>,
): Promise<T> {
  const userId = actor.userId;
  if (actor.actorType !== "user" || !userId) throw new ForbiddenError("A signed-in workspace member is required.");
  return withTenantContext(db, { tenantId: actor.tenantId, userId, actorRole: "authenticated" }, async tx => {
    const [membership] = await tx.select({ userId: tenantMemberships.userId }).from(tenantMemberships).where(and(
      eq(tenantMemberships.tenantId, actor.tenantId), eq(tenantMemberships.userId, userId),
      eq(tenantMemberships.status, "ACTIVE"),
    )).limit(1);
    if (!membership) throw new ForbiddenError("Active workspace membership is required.");
    return run(tx, userId);
  });
}

export async function loadPersonalDesk(db: ShadowrootDb, actor: ActorPrincipal): Promise<PersonalDeskSnapshot> {
  return personalContext(db, actor, async (tx, userId) => {
    const [row] = await tx.select().from(personalOperatingDesks).where(and(
      eq(personalOperatingDesks.tenantId, actor.tenantId), eq(personalOperatingDesks.userId, userId),
    ));
    return row ? { revision: row.revision, document: desk.parse(row.document) } : {
      revision: 0,
      document: { priorities: [], projects: [], actions: [], ideas: [], reviews: [] },
    };
  });
}

export async function savePersonalDesk(
  db: ShadowrootDb, actor: ActorPrincipal, input: unknown,
): Promise<PersonalDeskSnapshot> {
  const parsed = saveInput.parse(input);
  if (parsed.tenantId !== actor.tenantId || parsed.userId !== actor.userId) {
    throw new ConflictError("Your active workspace or account changed. Refresh before saving.");
  }
  validateDesk(parsed.document);
  return personalContext(db, actor, async (tx, userId) => {
    const revision = parsed.revision + 1;
    const document = parsed.document;
    const changed = parsed.revision === 0
      ? await tx.insert(personalOperatingDesks).values({ tenantId: actor.tenantId, userId, revision, document })
        .onConflictDoNothing().returning({ revision: personalOperatingDesks.revision })
      : await tx.update(personalOperatingDesks).set({ revision, document, updatedAt: new Date() }).where(and(
        eq(personalOperatingDesks.tenantId, actor.tenantId), eq(personalOperatingDesks.userId, userId),
        eq(personalOperatingDesks.revision, parsed.revision),
      )).returning({ revision: personalOperatingDesks.revision });
    if (!changed.length) throw new ConflictError("This desk changed in another tab. Refresh before saving.");
    return { revision, document };
  });
}

export async function listPersonalDeskAudit(db: ShadowrootDb, actor: ActorPrincipal) {
  return personalContext(db, actor, (tx, userId) => tx.select({
    revision: personalDeskAudit.revision,
    operation: personalDeskAudit.operation,
    recordedAt: personalDeskAudit.recordedAt,
  }).from(personalDeskAudit).where(and(
    eq(personalDeskAudit.tenantId, actor.tenantId), eq(personalDeskAudit.userId, userId),
  )).orderBy(desc(personalDeskAudit.revision)).limit(100));
}
