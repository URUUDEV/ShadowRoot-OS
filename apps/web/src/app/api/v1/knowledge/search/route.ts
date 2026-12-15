import { searchKnowledge } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";

export const POST = withApiHandler(async ({ request, actor }) => {
  const body = await request.json();
  const { dbHandle } = getServerDatabase();
  const result = await searchKnowledge(dbHandle.db, actor, body);
  return NextResponse.json(result);
});
