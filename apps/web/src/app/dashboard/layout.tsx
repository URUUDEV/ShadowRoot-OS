import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { DashboardShell } from "@/components/shell/app-shell";
import { resolveAuthenticatedSession } from "@/lib/auth-session";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  let session;
  try {
    session = await resolveAuthenticatedSession();
  } catch {
    redirect("/login");
  }

  return (
    <DashboardShell
      session={{
        email: session.email,
        role: session.role,
        aal: session.aal,
        activeTenantId: session.activeTenantId,
        activeTenantName: session.activeTenantName,
        availableTenants: session.availableTenants,
      }}
    >
      {children}
    </DashboardShell>
  );
}
