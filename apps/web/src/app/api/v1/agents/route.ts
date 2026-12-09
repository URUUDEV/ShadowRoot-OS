import { listAgents, registerAgent } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerServices } from "@/lib/server-services";

export const GET = withApiHandler(async ({ actor }) => {
  const { dbHandle } = getServerServices();
  const agents = await listAgents(dbHandle.db, actor);
  return NextResponse.json({ agents });
});

export const POST = withApiHandler(async ({ request, actor }) => {
  const body = await request.json();
  const { dbHandle } = getServerServices();
  const agent = await registerAgent(dbHandle.db, actor, body);
  return NextResponse.json({ agent }, { status: 201 });
});
