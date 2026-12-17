import { getCommercialCatalogue } from "@shadowroot/core";
import { CatalogueEditor } from "@/components/dashboard/catalogue-editor";
import { resolveAuthenticatedSession,sessionToActorPrincipal } from "@/lib/auth-session";
import { getServerDatabase } from "@/lib/server-services";
export default async function CommercialPage(){const session=await resolveAuthenticatedSession();if(!["owner","admin"].includes(session.role))return <p>Administrator access is required.</p>;const catalogue=await getCommercialCatalogue(getServerDatabase().dbHandle.db,sessionToActorPrincipal(session));return <CatalogueEditor key={catalogue.version} catalogue={catalogue}/>;}
