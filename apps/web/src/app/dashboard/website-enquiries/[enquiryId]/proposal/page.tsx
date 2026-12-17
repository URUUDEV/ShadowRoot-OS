import { getEnquiryProposal } from "@shadowroot/core";
import { ProposalEditor } from "@/components/dashboard/proposal-editor";
import { resolveAuthenticatedSession,sessionToActorPrincipal } from "@/lib/auth-session";
import { getServerDatabase } from "@/lib/server-services";
export default async function ProposalPage({params}:{params:Promise<{enquiryId:string}>}){
 const session=await resolveAuthenticatedSession();if(!["owner","admin"].includes(session.role))return <p>Administrator access is required.</p>;
 const {enquiryId}=await params,data=await getEnquiryProposal(getServerDatabase().dbHandle.db,sessionToActorPrincipal(session),enquiryId);
 return <ProposalEditor key={`${data.proposal?.revision??0}:${data.proposal?.status??"new"}`} acceptance={data.acceptance ? { acceptedAt: data.acceptance.acceptedAt.toISOString(), evidenceReference: data.acceptance.evidenceReference } : null} enquiryId={enquiryId} reference={data.enquiry.reference} enquiryMessage={String(data.enquiry.brief.message??"")} catalogue={data.catalogue} portalIssued={data.portalIssued} proposal={data.proposal?{id:data.proposal.id,reference:data.proposal.reference,revision:data.proposal.revision,status:data.proposal.status,approvedRevision:data.proposal.approvedRevision}:null} versions={data.versions.map(v=>({revision:v.revision,snapshot:v.snapshot}))}/>;
}
