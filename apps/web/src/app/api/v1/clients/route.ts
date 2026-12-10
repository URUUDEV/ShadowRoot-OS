import { createClient, listClients } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";

export const GET = withApiHandler(async ({ actor }) => {
  const { dbHandle } = getServerDatabase();
  const clients = await listClients(dbHandle.db, actor);
  return NextResponse.json({ clients });
});

export const POST = withApiHandler(async ({ request, actor }) => {
  const body = await request.json();
  const { dbHandle } = getServerDatabase();
  const client = await createClient(dbHandle.db, actor, body);
  return NextResponse.json({ client }, { status: 201 });
});
