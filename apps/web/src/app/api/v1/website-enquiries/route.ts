import { listWebsiteEnquiries, updateWebsiteEnquiry } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";
export const GET = withApiHandler(async ({ actor }) => {
  const enquiries = await listWebsiteEnquiries(getServerDatabase().dbHandle.db, actor);
  return NextResponse.json({ enquiries });
});
export const PATCH = withApiHandler(async ({ actor, request }) => {
  // Mutations require a same-origin browser request as well as the existing session + RBAC.
  if (request.headers.get("origin") !== request.nextUrl.origin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const result = await updateWebsiteEnquiry(getServerDatabase().dbHandle.db, actor, await request.json());
  return NextResponse.json(result);
});
