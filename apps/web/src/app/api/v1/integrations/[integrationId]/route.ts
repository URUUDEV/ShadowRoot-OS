import { updateTenantIntegrationStatus } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ integrationId: string }> }
) {
  const { integrationId } = await context.params;
  return withApiHandler(
    async ({ request: req, actor }) => {
      const body = (await req.json()) as Record<string, unknown>;
      const { dbHandle } = getServerDatabase();
      const integration = await updateTenantIntegrationStatus(
        dbHandle.db,
        actor,
        {
          ...body,
          integrationId,
        } as never
      );
      return NextResponse.json({ integration });
    },
    { maxRequestsPerMinute: 30 }
  )(request as never);
}
