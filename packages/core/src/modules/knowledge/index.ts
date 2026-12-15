import {
  departments,
  knowledgeChunks,
  knowledgeDocuments,
  projects,
  withTenantContext,
  type ShadowrootDb,
} from "@shadowroot/db";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { ConflictError, NotFoundError } from "../../errors.js";
import { recordAuditEvent } from "../audit-logging/index.js";
import { authorizeAction, type ActorPrincipal } from "../permissions/index.js";

export const EMBEDDING_DIMENSIONS = 256;

export const KNOWLEDGE_CATEGORIES = [
  "RUNBOOK",
  "ARCHITECTURE",
  "PLAYBOOK",
  "POLICY",
  "POSTMORTEM",
] as const;

export const KNOWLEDGE_CLASSIFICATIONS = [
  "PUBLIC",
  "INTERNAL",
  "CONFIDENTIAL",
  "CLIENT_SECURITY_EVIDENCE",
] as const;

export const KNOWLEDGE_STATUSES = ["DRAFT", "VERIFIED", "ARCHIVED"] as const;

export interface EmbeddingProvider {
  embedText(redactedText: string): Promise<number[]>;
}

const SECRET_REDACTION_PATTERNS: ReadonlyArray<{ pattern: RegExp; label: string }> = [
  {
    pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/gi,
    label: "[REDACTED_PRIVATE_KEY]",
  },
  {
    pattern: /\b(sb_secret_[A-Za-z0-9_-]+|sk-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16})\b/g,
    label: "[REDACTED_API_KEY]",
  },
  {
    pattern: /\bBearer\s+[A-Za-z0-9._~+/-]{20,}=*/gi,
    label: "Bearer [REDACTED_TOKEN]",
  },
  {
    pattern: /\b(postgres(?:ql)?|rediss?):\/\/[^\s"'<>]+/gi,
    label: "[REDACTED_CONNECTION_URI]",
  },
];

/**
 * Scrubs inline secrets, private keys, bearer tokens, and connection URIs
 * BEFORE persisting or generating vector embeddings.
 */
export function redactKnowledgeText(raw: string): {
  text: string;
  redacted: boolean;
} {
  let current = raw;
  let redacted = false;
  for (const rule of SECRET_REDACTION_PATTERNS) {
    const next = current.replace(rule.pattern, () => {
      redacted = true;
      return rule.label;
    });
    current = next;
  }
  return { text: current, redacted };
}

/**
 * Splits verified runbooks/documents into bounded overlapping chunks for RAG retrieval.
 */
export function chunkKnowledgeText(
  text: string,
  maxChars = 850,
  overlapChars = 120
): string[] {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];
  if (normalized.length <= maxChars) return [normalized];

  const paragraphs = normalized.split(/\n{2,}/);
  const chunks: string[] = [];
  let buffer = "";

  for (const para of paragraphs) {
    const cleanPara = para.trim();
    if (!cleanPara) continue;

    if (buffer.length + cleanPara.length + 2 <= maxChars) {
      buffer = buffer ? `${buffer}\n\n${cleanPara}` : cleanPara;
      continue;
    }

    if (buffer) {
      chunks.push(buffer);
      const tail = buffer.slice(Math.max(0, buffer.length - overlapChars));
      buffer = tail ? `${tail}\n\n${cleanPara}` : cleanPara;
    } else {
      buffer = cleanPara;
    }

    while (buffer.length > maxChars) {
      chunks.push(buffer.slice(0, maxChars));
      buffer = buffer.slice(maxChars - overlapChars);
    }
  }

  if (buffer.trim()) {
    chunks.push(buffer.trim());
  }

  return chunks;
}

function fnv1aHash(token: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < token.length; i++) {
    h ^= token.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Deterministic 256-dim L2-normalized semantic feature-hashing encoder.
 * Runs 100% locally with zero external network transmission (safe for CLIENT_SECURITY_EVIDENCE).
 */
export function computeLocalSemanticEmbedding(text: string): number[] {
  const vec = new Float64Array(EMBEDDING_DIMENSIONS);
  const cleaned = text.toLowerCase().replace(/[^a-z0-9_\s-]/g, " ");
  const words = cleaned
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2);

  const addFeature = (feature: string, weight: number) => {
    const h1 = fnv1aHash(feature, 0x811c9dc5);
    const h2 = fnv1aHash(feature, 0x9e3779b9);
    const idx = h1 % EMBEDDING_DIMENSIONS;
    const sign = (h2 & 1) === 0 ? 1 : -1;
    vec[idx] = (vec[idx] ?? 0) + sign * weight;
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    addFeature(`w:${w}`, 2.0);
    if (i + 1 < words.length) {
      addFeature(`bg:${w}_${words[i + 1]!}`, 1.4);
    }
    if (w.length >= 4) {
      for (let j = 0; j <= w.length - 3; j++) {
        addFeature(`c3:${w.slice(j, j + 3)}`, 0.45);
      }
    }
  }

  let normSq = 0;
  for (let i = 0; i < EMBEDDING_DIMENSIONS; i++) {
    const v = vec[i] ?? 0;
    normSq += v * v;
  }

  const norm = normSq > 0 ? Math.sqrt(normSq) : 1;
  const out: number[] = new Array<number>(EMBEDDING_DIMENSIONS);
  for (let i = 0; i < EMBEDDING_DIMENSIONS; i++) {
    out[i] = Number(((vec[i] ?? 0) / norm).toFixed(6));
  }
  return out;
}

function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < len; i++) {
    dot += (a[i] ?? 0) * (b[i] ?? 0);
  }
  return dot;
}

export const IngestKnowledgeDocumentSchema = z.object({
  docCode: z
    .string()
    .trim()
    .min(3)
    .max(48)
    .regex(/^[A-Z0-9-]+$/),
  title: z.string().trim().min(3).max(180),
  category: z.enum(KNOWLEDGE_CATEGORIES).default("RUNBOOK"),
  classification: z.enum(KNOWLEDGE_CLASSIFICATIONS).default("INTERNAL"),
  status: z.enum(KNOWLEDGE_STATUSES).default("VERIFIED"),
  departmentId: z.string().uuid().optional(),
  projectId: z.string().uuid().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(16).default([]),
  summary: z.string().trim().max(600).optional(),
  body: z.string().trim().min(20).max(40_000),
});

export const UpdateKnowledgeDocumentStatusSchema = z.object({
  documentId: z.string().uuid(),
  status: z.enum(KNOWLEDGE_STATUSES),
});

export const SearchKnowledgeSchema = z.object({
  query: z.string().trim().min(2).max(500),
  category: z.enum(KNOWLEDGE_CATEGORIES).optional(),
  limit: z.number().int().min(1).max(20).default(8),
});

function isPgUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

function tenantRole(actor: ActorPrincipal): "authenticated" | "worker" {
  return actor.actorType === "user" ? "authenticated" : "worker";
}

export async function listKnowledgeDocuments(
  db: ShadowrootDb,
  actor: ActorPrincipal
) {
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "knowledge:read", {
        enforceMfaPolicy: false,
      });

      return tx
        .select({
          id: knowledgeDocuments.id,
          docCode: knowledgeDocuments.docCode,
          title: knowledgeDocuments.title,
          category: knowledgeDocuments.category,
          classification: knowledgeDocuments.classification,
          status: knowledgeDocuments.status,
          departmentId: knowledgeDocuments.departmentId,
          departmentCode: departments.code,
          projectId: knowledgeDocuments.projectId,
          projectKey: projects.projectKey,
          tags: knowledgeDocuments.tags,
          summary: knowledgeDocuments.summary,
          chunkCount: knowledgeDocuments.chunkCount,
          redactionApplied: knowledgeDocuments.redactionApplied,
          createdAt: knowledgeDocuments.createdAt,
          updatedAt: knowledgeDocuments.updatedAt,
        })
        .from(knowledgeDocuments)
        .leftJoin(
          departments,
          eq(knowledgeDocuments.departmentId, departments.id)
        )
        .leftJoin(projects, eq(knowledgeDocuments.projectId, projects.id))
        .where(eq(knowledgeDocuments.tenantId, actor.tenantId))
        .orderBy(desc(knowledgeDocuments.updatedAt));
    }
  );
}

export async function ingestKnowledgeDocument(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof IngestKnowledgeDocumentSchema>,
  embeddingProvider?: EmbeddingProvider
) {
  const parsed = IngestKnowledgeDocumentSchema.parse(input);
  const scrubbedBody = redactKnowledgeText(parsed.body);
  const scrubbedSummary = parsed.summary
    ? redactKnowledgeText(parsed.summary)
    : null;

  const chunks = chunkKnowledgeText(`${parsed.title}\n\n${scrubbedBody.text}`);
  const embeddings: number[][] = [];
  for (const chunkText of chunks) {
    const emb = embeddingProvider
      ? await embeddingProvider.embedText(chunkText)
      : computeLocalSemanticEmbedding(chunkText);
    embeddings.push(emb);
  }

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "knowledge:write", {
        departmentId: parsed.departmentId,
        enforceMfaPolicy: false,
      });

      if (parsed.departmentId) {
        const [dept] = await tx
          .select({ id: departments.id })
          .from(departments)
          .where(
            and(
              eq(departments.id, parsed.departmentId),
              eq(departments.tenantId, actor.tenantId)
            )
          )
          .limit(1);
        if (!dept) {
          throw new NotFoundError("Referenced department not found in tenant.");
        }
      }

      if (parsed.projectId) {
        const [proj] = await tx
          .select({ id: projects.id })
          .from(projects)
          .where(
            and(
              eq(projects.id, parsed.projectId),
              eq(projects.tenantId, actor.tenantId)
            )
          )
          .limit(1);
        if (!proj) {
          throw new NotFoundError("Referenced project not found in tenant.");
        }
      }

      try {
        const redactionApplied =
          scrubbedBody.redacted || Boolean(scrubbedSummary?.redacted);

        const [doc] = await tx
          .insert(knowledgeDocuments)
          .values({
            tenantId: actor.tenantId,
            docCode: parsed.docCode,
            title: parsed.title,
            category: parsed.category,
            classification: parsed.classification,
            status: parsed.status,
            departmentId: parsed.departmentId ?? null,
            projectId: parsed.projectId ?? null,
            tags: parsed.tags,
            summary: scrubbedSummary?.text ?? null,
            redactedBody: scrubbedBody.text,
            chunkCount: chunks.length,
            redactionApplied,
            authorUserId: actor.userId!,
          })
          .returning();

        for (let idx = 0; idx < chunks.length; idx++) {
          const content = chunks[idx]!;
          const embedding = embeddings[idx]!;
          await tx.insert(knowledgeChunks).values({
            tenantId: actor.tenantId,
            documentId: doc!.id,
            chunkIndex: idx,
            content,
            tokenEstimate: Math.max(1, Math.ceil(content.length / 4)),
            embedding,
          });
        }

        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorType: actor.actorType === "user" ? "user" : "system",
          actorId: actor.userId ?? "system",
          eventType: "knowledge.document_ingested",
          targetType: "knowledge_document",
          targetId: doc!.id,
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
          metadata: {
            docCode: doc!.docCode,
            category: doc!.category,
            classification: doc!.classification,
            chunkCount: doc!.chunkCount,
            redactionApplied,
          },
        });

        return doc!;
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          throw new ConflictError(
            `Knowledge document code "${parsed.docCode}" already exists.`
          );
        }
        throw err;
      }
    }
  );
}

export async function updateKnowledgeDocumentStatus(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof UpdateKnowledgeDocumentStatusSchema>
) {
  const parsed = UpdateKnowledgeDocumentStatusSchema.parse(input);

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "knowledge:write", {
        enforceMfaPolicy: false,
      });

      const [updated] = await tx
        .update(knowledgeDocuments)
        .set({ status: parsed.status, updatedAt: new Date() })
        .where(
          and(
            eq(knowledgeDocuments.tenantId, actor.tenantId),
            eq(knowledgeDocuments.id, parsed.documentId)
          )
        )
        .returning();

      if (!updated) {
        throw new NotFoundError("Knowledge document not found.");
      }

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: actor.actorType === "user" ? "user" : "system",
        actorId: actor.userId ?? "system",
        eventType: "knowledge.document_status_updated",
        targetType: "knowledge_document",
        targetId: updated.id,
        metadata: { status: updated.status },
      });

      return updated;
    }
  );
}

export interface KnowledgeSearchHit {
  chunkId: string;
  documentId: string;
  docCode: string;
  title: string;
  category: string;
  classification: string;
  chunkIndex: number;
  snippet: string;
  vectorScore: number;
  keywordScore: number;
  combinedScore: number;
}

/**
 * Executes tenant-isolated hybrid vector + PostgreSQL full-text search.
 * Automatically leverages native pgvector HNSW (`embedding_vec <=> query`) when
 * installed (Supabase / Docker), falling back seamlessly to exact array cosine + FTS.
 */
export async function searchKnowledge(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof SearchKnowledgeSchema>,
  embeddingProvider?: EmbeddingProvider
): Promise<{
  retrievalEngine: "pgvector_hnsw" | "native_array_hybrid";
  hits: KnowledgeSearchHit[];
}> {
  const parsed = SearchKnowledgeSchema.parse(input);
  const scrubbedQuery = redactKnowledgeText(parsed.query).text;
  const queryEmbedding = embeddingProvider
    ? await embeddingProvider.embedText(scrubbedQuery)
    : computeLocalSemanticEmbedding(scrubbedQuery);

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "knowledge:read", {
        enforceMfaPolicy: false,
      });

      const colCheck = await tx.execute(
        sql`select udt_schema from information_schema.columns where table_schema = 'public' and table_name = 'knowledge_chunks' and column_name = 'embedding_vec' limit 1`
      );
      const udtSchema = Array.from(
        colCheck as unknown as Iterable<{ udt_schema?: string }>
      )[0]?.udt_schema;

      const categorySql = parsed.category
        ? sql`and kd.category = ${parsed.category}`
        : sql``;

      if (udtSchema === "extensions" || udtSchema === "public") {
        const vecLiteral = `[${queryEmbedding
          .map((n) => Number(n).toFixed(6))
          .join(",")}]`;
        const qualifiedVectorType = sql.raw(`${udtSchema}.vector(256)`);

        const pgVectorRows = await tx.execute(sql`
          select
            kc.id as chunk_id,
            kc.document_id,
            kc.chunk_index,
            kc.content,
            kd.doc_code,
            kd.title,
            kd.category,
            kd.classification,
            (1 - (kc.embedding_vec <=> ${vecLiteral}::${qualifiedVectorType}))::float8 as vector_score,
            coalesce(
              ts_rank_cd(
                to_tsvector('english', kc.content),
                websearch_to_tsquery('english', ${scrubbedQuery})
              ),
              0
            )::float8 as keyword_score
          from public.knowledge_chunks kc
          inner join public.knowledge_documents kd
            on kd.id = kc.document_id and kd.tenant_id = kc.tenant_id
          where kc.tenant_id = ${actor.tenantId}::uuid
            and kd.status = 'VERIFIED'
            and kc.embedding_vec is not null
            ${categorySql}
          order by
            (
              (1 - (kc.embedding_vec <=> ${vecLiteral}::${qualifiedVectorType})) * 0.72 +
              least(
                1.0,
                coalesce(
                  ts_rank_cd(
                    to_tsvector('english', kc.content),
                    websearch_to_tsquery('english', ${scrubbedQuery})
                  ),
                  0
                )
              ) * 0.28
            ) desc
          limit ${parsed.limit}
        `);

        interface RawPgVectorRow {
          chunk_id: string;
          document_id: string;
          chunk_index: number;
          content: string;
          doc_code: string;
          title: string;
          category: string;
          classification: string;
          vector_score: number;
          keyword_score: number;
        }

        const hits = Array.from(
          pgVectorRows as unknown as Iterable<RawPgVectorRow>
        ).map((r) => {
          const vScore = Number(r.vector_score ?? 0);
          const kScore = Math.min(1, Number(r.keyword_score ?? 0));
          return {
            chunkId: r.chunk_id,
            documentId: r.document_id,
            docCode: r.doc_code,
            title: r.title,
            category: r.category,
            classification: r.classification,
            chunkIndex: Number(r.chunk_index),
            snippet: r.content,
            vectorScore: Number(vScore.toFixed(4)),
            keywordScore: Number(kScore.toFixed(4)),
            combinedScore: Number((vScore * 0.72 + kScore * 0.28).toFixed(4)),
          };
        });

        return { retrievalEngine: "pgvector_hnsw", hits };
      }

      // Fallback hybrid array cosine + PostgreSQL FTS when pgvector binary is absent locally
      const fallbackRows = await tx.execute(sql`
        select
          kc.id as chunk_id,
          kc.document_id,
          kc.chunk_index,
          kc.content,
          kc.embedding,
          kd.doc_code,
          kd.title,
          kd.category,
          kd.classification,
          coalesce(
            ts_rank_cd(
              to_tsvector('english', kc.content),
              websearch_to_tsquery('english', ${scrubbedQuery})
            ),
            0
          )::float8 as keyword_score
        from public.knowledge_chunks kc
        inner join public.knowledge_documents kd
          on kd.id = kc.document_id and kd.tenant_id = kc.tenant_id
        where kc.tenant_id = ${actor.tenantId}::uuid
          and kd.status = 'VERIFIED'
          ${categorySql}
        limit 250
      `);

      interface RawFallbackRow {
        chunk_id: string;
        document_id: string;
        chunk_index: number;
        content: string;
        embedding: number[];
        doc_code: string;
        title: string;
        category: string;
        classification: string;
        keyword_score: number;
      }

      const scored = Array.from(
        fallbackRows as unknown as Iterable<RawFallbackRow>
      )
        .map((r) => {
          const embArray = Array.isArray(r.embedding) ? r.embedding : [];
          const vScore = cosineSimilarity(queryEmbedding, embArray);
          const kScore = Math.min(1, Number(r.keyword_score ?? 0));
          const combined = vScore * 0.72 + kScore * 0.28;
          return {
            chunkId: r.chunk_id,
            documentId: r.document_id,
            docCode: r.doc_code,
            title: r.title,
            category: r.category,
            classification: r.classification,
            chunkIndex: Number(r.chunk_index),
            snippet: r.content,
            vectorScore: Number(vScore.toFixed(4)),
            keywordScore: Number(kScore.toFixed(4)),
            combinedScore: Number(combined.toFixed(4)),
          };
        })
        .sort((a, b) => b.combinedScore - a.combinedScore)
        .slice(0, parsed.limit);

      return { retrievalEngine: "native_array_hybrid", hits: scored };
    }
  );
}
