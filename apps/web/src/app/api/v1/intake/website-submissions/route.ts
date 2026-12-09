import { handleWebsiteIntake } from "@/lib/website-intake";
import { getServerDatabase } from "@/lib/server-services";

export const runtime = "nodejs";

export async function POST(request: Request) {
  return handleWebsiteIntake(request, {
    secret:
      process.env.WEBSITE_INTAKE_SECRET ??
      process.env.SHADOWROOT_WEBSITE_INTAKE_SECRET,
    tenantId: process.env.WEBSITE_INTAKE_TENANT_ID,
    getDb: () => getServerDatabase().dbHandle.db,
  });
}
