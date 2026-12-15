import {
  createEngineeringRepository,
  listEngineeringRepositories,
} from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";

export const GET = withApiHandler(async ({ actor }) => {
  const { dbHandle } = getServerDatabase();
  const repositories = await listEngineeringRepositories(dbHandle.db, actor);
  return NextResponse.json({ repositories });
});

export const POST = withApiHandler(async ({ request, actor }) => {
  const body = await request.json();
  const { dbHandle } = getServerDatabase();
  const repository = await createEngineeringRepository(dbHandle.db, actor, body);
  return NextResponse.json({ repository }, { status: 201 });
});
