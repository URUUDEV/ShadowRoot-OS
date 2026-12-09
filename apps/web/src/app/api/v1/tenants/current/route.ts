import {
  getTenantOverview,
  updateTenantSecuritySettings,
} from "@shadowroot/core";
import { NextResponse } from "next/server";
import { z } from "zod";
import { withApiHandler } from "@/lib/api-handler";
import { ACTIVE_TENANT_COOKIE } from "@/lib/auth-session";
import { getServerServices } from "@/lib/server-services";

export const GET = withApiHandler(async ({ actor, session }) => {
  const { dbHandle } = getServerServices();
  const tenant = await getTenantOverview(dbHandle.db, actor);
  return NextResponse.json({
    tenant,
    activeRole: session.role,
    aal: session.aal,
    availableTenants: session.availableTenants,
  });
});

export const PATCH = withApiHandler(async ({ request, actor }) => {
  const body = await request.json();
  const { dbHandle } = getServerServices();
  const updated = await updateTenantSecuritySettings(dbHandle.db, actor, body);
  return NextResponse.json({ tenant: updated });
});

const SwitchTenantSchema = z.object({
  tenantId: z.string().uuid(),
});

export const POST = withApiHandler(async ({ request, session }) => {
  const body = SwitchTenantSchema.parse(await request.json());
  const membership = session.availableTenants.find(
    (t) => t.tenantId === body.tenantId
  );
  if (!membership) {
    return NextResponse.json(
      { error: "Membership not found for requested tenant." },
      { status: 403 }
    );
  }
  const response = NextResponse.json({ activeTenant: membership });
  response.cookies.set(ACTIVE_TENANT_COOKIE, membership.tenantId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.APP_ENV !== "development",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  return response;
});
