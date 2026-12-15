import { updateKnowledgeDocumentStatus } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ documentId: string }> }
) {
  const { documentId } = await context.params;
  return withApiHandler(async ({ request: req, actor }) => {
    const body = (await req.json()) as Record<string, unknown>;
    const { dbHandle } = getServerDatabase();
    const document = await updateKnowledgeDocumentStatus(dbHandle.db, actor, {
      ...body,
      documentId,
    } as never);
    return NextResponse.json({ document });
  })(request as never);
}
