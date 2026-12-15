import {
  ingestKnowledgeDocument,
  listKnowledgeDocuments,
} from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";

export const GET = withApiHandler(async ({ actor }) => {
  const { dbHandle } = getServerDatabase();
  const documents = await listKnowledgeDocuments(dbHandle.db, actor);
  return NextResponse.json({ documents });
});

export const POST = withApiHandler(async ({ request, actor }) => {
  const body = await request.json();
  const { dbHandle } = getServerDatabase();
  const document = await ingestKnowledgeDocument(dbHandle.db, actor, body);
  return NextResponse.json({ document }, { status: 201 });
});
