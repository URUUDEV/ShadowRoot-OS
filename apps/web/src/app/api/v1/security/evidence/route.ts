import { listEvidenceObjects, prepareEvidenceUpload } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase, getServerServices } from "@/lib/server-services";

export const GET = withApiHandler(async ({ actor }) => {
  const { dbHandle } = getServerDatabase();
  const evidence = await listEvidenceObjects(dbHandle.db, actor);
  return NextResponse.json({ evidence });
});

export const POST = withApiHandler(async ({ request, actor }) => {
  const body = await request.json();
  const { dbHandle, storage } = getServerServices();
  const prepared = await prepareEvidenceUpload(dbHandle.db, actor, storage, body);
  return NextResponse.json(prepared, { status: 201 });
});
