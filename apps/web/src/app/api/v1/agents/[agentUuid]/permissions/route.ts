import {
  assignAgentPermission,
  revokeAgentPermission,
} from "@shadowroot/core";
import { NextResponse } from "next/server";
import { z } from "zod";
import { withApiHandler } from "@/lib/api-handler";
import { getServerServices } from "@/lib/server-services";

export async function POST(
  request: Request,
  context: { params: Promise<{ agentUuid: string }> }
) {
  const { agentUuid } = await context.params;
  return withApiHandler(async ({ request: req, actor }) => {
    const body = (await req.json()) as Record<string, unknown>;
    const { dbHandle } = getServerServices();
    const assignment = await assignAgentPermission(dbHandle.db, actor, {
      ...body,
      agentUuid,
    } as never);
    return NextResponse.json({ assignment }, { status: 201 });
  })(request as never);
}

const RevokeBodySchema = z.object({
  permissionKey: z.string().min(3),
});

export async function DELETE(
  request: Request,
  context: { params: Promise<{ agentUuid: string }> }
) {
  const { agentUuid } = await context.params;
  return withApiHandler(async ({ request: req, actor }) => {
    const body = RevokeBodySchema.parse(await req.json());
    const { dbHandle } = getServerServices();
    await revokeAgentPermission(dbHandle.db, actor, {
      agentUuid,
      permissionKey: body.permissionKey,
    });
    return NextResponse.json({ revoked: true });
  })(request as never);
}
