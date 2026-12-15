import {
  listTenantIntegrations,
  registerOrUpdateTenantIntegration,
} from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";

export const GET = withApiHandler(async ({ actor }) => {
  const { dbHandle } = getServerDatabase();
  const integrations = await listTenantIntegrations(
    dbHandle.db,
    actor,
    (envKey) =>
      Boolean(process.env[envKey] && process.env[envKey]!.trim().length > 0)
  );
  return NextResponse.json({ integrations });
});

export const POST = withApiHandler(
  async ({ request, actor }) => {
    const body = await request.json();
    const { dbHandle } = getServerDatabase();
    const integration = await registerOrUpdateTenantIntegration(
      dbHandle.db,
      actor,
      body
    );
    return NextResponse.json({ integration }, { status: 201 });
  },
  { maxRequestsPerMinute: 30 }
);
