import { listWebsiteEnquiries } from "@shadowroot/core";
import { resolveAuthenticatedSession, sessionToActorPrincipal } from "@/lib/auth-session";
import { getServerDatabase } from "@/lib/server-services";
import { PageHeader } from "@/components/ui/primitives";
import { WebsiteInbox } from "@/components/dashboard/website-inbox";
export default async function WebsiteEnquiriesPage() {
  const session = await resolveAuthenticatedSession();
  const enquiries = await listWebsiteEnquiries(getServerDatabase().dbHandle.db, sessionToActorPrincipal(session));
  return <div><PageHeader eyebrow="Business Development" title="Website enquiries" description="Project and Academy briefs received from the public website. Review each enquiry before taking action." />
    <WebsiteInbox enquiries={JSON.parse(JSON.stringify(enquiries))} />
  </div>;
}
