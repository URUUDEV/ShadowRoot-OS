import {listBillingAdministration,readBillingMailConfig} from "@shadowroot/core";
import {AdminBilling} from "@/components/billing/admin-billing";
import {resolveAuthenticatedSession,sessionToActorPrincipal} from "@/lib/auth-session";
import {getServerDatabase} from "@/lib/server-services";
export default async function BillingPage({searchParams}:{searchParams:Promise<{proposal?:string}>}){const session=await resolveAuthenticatedSession();if(!["owner","admin"].includes(session.role))return <p>Administrator access is required.</p>;const data=await listBillingAdministration(getServerDatabase().dbHandle.db,sessionToActorPrincipal(session)),params=await searchParams;return <AdminBilling data={JSON.parse(JSON.stringify(data))} preselected={params.proposal??""} emailConfigured={Boolean(readBillingMailConfig())}/>;}
