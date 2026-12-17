import { randomUUID } from "node:crypto";
import { billingAccounts,commercialCatalogues,enquiryProposals,proposalVersions,proposalAcceptances,websiteEnquiries,tenantMemberships,tenants,withTenantContext,type ShadowrootDb,type ShadowrootTx } from "@shadowroot/db";
import { and,desc,eq,inArray,ne } from "drizzle-orm";
import { z } from "zod";
import { ConflictError,ForbiddenError,NotFoundError,ValidationError } from "../../errors.js";
import { authorizeAction,type ActorPrincipal } from "../permissions/index.js";
import { recordAuditEvent } from "../audit-logging/index.js";
import { CatalogueSchema,DEFAULT_CATALOGUE,ProposalInputSchema,calculateProposal } from "./rules.js";
export * from "./rules.js";

export async function requireCommercialAdmin(tx:ShadowrootTx,actor:ActorPrincipal,approval=false){
 if(actor.actorType!=="user"||!actor.userId||!["owner","admin"].includes(actor.role))throw new ForbiddenError("An administrator is required.");
 await authorizeAction(tx,actor,approval?"approvals:decide":"enquiries:write");
 const [member]=await tx.select({id:tenantMemberships.id}).from(tenantMemberships).where(and(eq(tenantMemberships.tenantId,actor.tenantId),eq(tenantMemberships.userId,actor.userId),eq(tenantMemberships.status,"ACTIVE"),inArray(tenantMemberships.role,["owner","admin"]))).limit(1);
 if(!member)throw new ForbiddenError("Active administrator membership is required.");
}
function context<T>(db:ShadowrootDb,actor:ActorPrincipal,fn:(tx:ShadowrootTx)=>Promise<T>){return withTenantContext(db,{tenantId:actor.tenantId,userId:actor.userId,actorRole:"authenticated"},fn);}
async function catalogue(tx:ShadowrootTx,tenantId:string){const [record]=await tx.select().from(commercialCatalogues).where(eq(commercialCatalogues.tenantId,tenantId));return record?CatalogueSchema.parse(record.document):DEFAULT_CATALOGUE;}
export async function getCommercialCatalogue(db:ShadowrootDb,actor:ActorPrincipal){return context(db,actor,async tx=>{await requireCommercialAdmin(tx,actor);return catalogue(tx,actor.tenantId);});}
export async function saveCommercialCatalogue(db:ShadowrootDb,actor:ActorPrincipal,input:unknown){
 const p=z.object({expectedVersion:z.number().int().min(1),catalogue:CatalogueSchema}).strict().parse(input);
 return context(db,actor,async tx=>{await requireCommercialAdmin(tx,actor,true);
  // Serialize first publication as well as updates, using the tenant's existing row lock.
  await tx.select({id:tenants.id}).from(tenants).where(eq(tenants.id,actor.tenantId)).for("update");
  const current=await catalogue(tx,actor.tenantId);if(current.version!==p.expectedVersion)throw new ConflictError("Catalogue changed. Reload before saving.");
  const next=CatalogueSchema.parse({...p.catalogue,version:current.version+1});
  await tx.insert(commercialCatalogues).values({tenantId:actor.tenantId,version:next.version,document:next,updatedBy:actor.userId!}).onConflictDoUpdate({target:commercialCatalogues.tenantId,set:{version:next.version,document:next,updatedBy:actor.userId!,updatedAt:new Date()}});
  await recordAuditEvent(tx,{tenantId:actor.tenantId,actorType:"user",actorId:actor.userId!,eventType:"commercial.catalogue_updated",targetType:"commercial_catalogue",targetId:actor.tenantId,metadata:{version:next.version}});return next;
 });
}
async function lockedEnquiry(tx:ShadowrootTx,actor:ActorPrincipal,id:string){const [e]=await tx.select().from(websiteEnquiries).where(and(eq(websiteEnquiries.tenantId,actor.tenantId),eq(websiteEnquiries.id,id))).for("update");if(!e)throw new NotFoundError("Enquiry not found.");return e;}
async function reconcileBillingBeforeProposalChange(
  tx: ShadowrootTx, tenantId: string, proposalId: string,
) {
  const accounts = await tx.select().from(billingAccounts).where(and(
    eq(billingAccounts.tenantId, tenantId), eq(billingAccounts.proposalId, proposalId),
  )).for("update");
  if (accounts.some(account => !["AWAITING_ACCEPTANCE", "CANCELLED"].includes(account.status))) {
    throw new ConflictError("Accepted quotations are locked. Use an amendment to change the agreed scope or schedule.");
  }
  await tx.update(billingAccounts).set({ status: "CANCELLED", emailEnabled: false }).where(and(
    eq(billingAccounts.tenantId, tenantId), eq(billingAccounts.proposalId, proposalId),
    eq(billingAccounts.status, "AWAITING_ACCEPTANCE"),
  ));
}

async function hasPortalBilling(tx: ShadowrootTx, tenantId: string, proposalId: string) {
  const [active] = await tx.select({ id: billingAccounts.id }).from(billingAccounts).where(and(
    eq(billingAccounts.tenantId, tenantId), eq(billingAccounts.proposalId, proposalId),
    ne(billingAccounts.status, "CANCELLED"),
  )).limit(1);
  return !!active;
}

async function findAcceptance(tx: ShadowrootTx, tenantId: string, proposalId: string) {
  const [record] = await tx.select().from(proposalAcceptances).where(and(
    eq(proposalAcceptances.tenantId, tenantId),
    eq(proposalAcceptances.proposalId, proposalId),
  ));
  return record ?? null;
}

export async function getEnquiryProposal(db:ShadowrootDb,actor:ActorPrincipal,enquiryId:string){
 z.uuid().parse(enquiryId);return context(db,actor,async tx=>{await requireCommercialAdmin(tx,actor);
 const [enquiry]=await tx.select().from(websiteEnquiries).where(and(eq(websiteEnquiries.tenantId,actor.tenantId),eq(websiteEnquiries.id,enquiryId))).limit(1);if(!enquiry)throw new NotFoundError("Enquiry not found.");
 const [proposal]=await tx.select().from(enquiryProposals).where(and(eq(enquiryProposals.tenantId,actor.tenantId),eq(enquiryProposals.enquiryId,enquiryId)));
 const versions=proposal?await tx.select().from(proposalVersions).where(and(eq(proposalVersions.tenantId,actor.tenantId),eq(proposalVersions.proposalId,proposal.id))).orderBy(desc(proposalVersions.revision)):[];
 const acceptance = proposal ? await findAcceptance(tx, actor.tenantId, proposal.id) : null;
 const portalIssued = proposal ? await hasPortalBilling(tx, actor.tenantId, proposal.id) : false;
 return{enquiry,proposal:proposal??null,versions,acceptance,portalIssued,catalogue:await catalogue(tx,actor.tenantId)};
 });
}
export async function saveEnquiryProposal(db:ShadowrootDb,actor:ActorPrincipal,enquiryId:string,input:unknown){
 z.uuid().parse(enquiryId);const p=z.object({expectedRevision:z.number().int().min(0),proposal:ProposalInputSchema}).strict().parse(input);
 return context(db,actor,async tx=>{await requireCommercialAdmin(tx,actor);const e=await lockedEnquiry(tx,actor,enquiryId);
 if(e.isVerificationTest||["SPAM","CLOSED"].includes(e.status))throw new ConflictError("Only active customer enquiries can have proposals.");
 const [existing]=await tx.select().from(enquiryProposals).where(and(eq(enquiryProposals.tenantId,actor.tenantId),eq(enquiryProposals.enquiryId,enquiryId)));
 if((existing?.revision??0)!==p.expectedRevision)throw new ConflictError("Proposal changed. Reload before saving.");
 if (existing && await findAcceptance(tx, actor.tenantId, existing.id)) throw new ConflictError("An accepted proposal cannot be revised.");
 let snapshot;try{snapshot=calculateProposal(p.proposal,await catalogue(tx,actor.tenantId));}catch(error){throw new ValidationError(error instanceof Error?error.message:"Invalid proposal.");}
 if (existing) await reconcileBillingBeforeProposalChange(tx, actor.tenantId, existing.id);
 const revision=(existing?.revision??0)+1,id=existing?.id??randomUUID();
 const changes={revision,status:"DRAFT" as const,approvedRevision:null,approvedBy:null,approvedAt:null,updatedAt:new Date()};
 const [proposal]=existing?await tx.update(enquiryProposals).set(changes).where(and(eq(enquiryProposals.tenantId,actor.tenantId),eq(enquiryProposals.id,id))).returning():await tx.insert(enquiryProposals).values({id,tenantId:actor.tenantId,enquiryId,reference:`QUO-${id.toUpperCase()}`,...changes}).returning();
 await tx.insert(proposalVersions).values({tenantId:actor.tenantId,proposalId:id,revision,snapshot,createdBy:actor.userId!});
 await recordAuditEvent(tx,{tenantId:actor.tenantId,actorType:"user",actorId:actor.userId!,eventType:"commercial.proposal_revised",targetType:"enquiry_proposal",targetId:id,metadata:{revision,catalogueVersion:snapshot.catalogueVersion,totalMinor:snapshot.totalMinor,approvalCleared:true}});
 return{proposal,snapshot};
 });
}
const transitions:Record<string,readonly string[]>={DRAFT:["SUBMITTED","CANCELLED"],SUBMITTED:["UNDER_REVIEW","REJECTED","CANCELLED"],UNDER_REVIEW:["APPROVED","REJECTED","CANCELLED"],APPROVED:["ISSUED","CANCELLED","EXPIRED"],ISSUED:["CANCELLED","EXPIRED"],REJECTED:[],EXPIRED:[],CANCELLED:[]};
export async function transitionEnquiryProposal(db:ShadowrootDb,actor:ActorPrincipal,enquiryId:string,input:unknown){
 z.uuid().parse(enquiryId);const p=z.object({expectedRevision:z.number().int().positive(),expectedStatus:z.string().max(30),status:z.enum(["SUBMITTED","UNDER_REVIEW","APPROVED","ISSUED","REJECTED","EXPIRED","CANCELLED"])}).strict().parse(input);
 return context(db,actor,async tx=>{await requireCommercialAdmin(tx,actor,true);const e=await lockedEnquiry(tx,actor,enquiryId);if(e.isVerificationTest||["SPAM","CLOSED"].includes(e.status))throw new ConflictError("This enquiry is not active.");
 const [current]=await tx.select().from(enquiryProposals).where(and(eq(enquiryProposals.tenantId,actor.tenantId),eq(enquiryProposals.enquiryId,enquiryId)));
 if(!current)throw new NotFoundError("Proposal not found.");if(current.revision!==p.expectedRevision||current.status!==p.expectedStatus)throw new ConflictError("Proposal changed. Reload before deciding.");
 if (await findAcceptance(tx, actor.tenantId, current.id)) throw new ConflictError("An accepted proposal cannot change status.");
 if(!transitions[current.status]?.includes(p.status))throw new ConflictError("Invalid proposal transition.");
 const [version]=await tx.select().from(proposalVersions).where(and(eq(proposalVersions.tenantId,actor.tenantId),eq(proposalVersions.proposalId,current.id),eq(proposalVersions.revision,current.revision)));
 if(!version)throw new ConflictError("Proposal snapshot missing.");
 const details=ProposalInputSchema.parse(version.snapshot.input),expires=Date.parse(details.expiresAt);
 if(["APPROVED","ISSUED"].includes(p.status)){
  if(expires<=Date.now())throw new ConflictError("Revise the expired quotation before approving or issuing.");
  if(details.pendingCosts)throw new ConflictError("Resolve pending domain or third-party costs before approval.");
  if(!e.assigneeUserId)throw new ConflictError("Assign an administrator before approval.");
  const [handler]=await tx.select({id:tenantMemberships.id}).from(tenantMemberships).where(and(eq(tenantMemberships.tenantId,actor.tenantId),eq(tenantMemberships.userId,e.assigneeUserId),eq(tenantMemberships.status,"ACTIVE"),inArray(tenantMemberships.role,["owner","admin"]))).limit(1);if(!handler)throw new ConflictError("Assigned administrator is no longer active.");
  if(p.status==="ISSUED"&&current.approvedRevision!==current.revision)throw new ConflictError("Approval does not match the current revision.");
 }
 if(p.status==="EXPIRED"&&expires>Date.now())throw new ConflictError("Quotation has not expired.");
 if (p.status === "CANCELLED" || p.status === "EXPIRED") await reconcileBillingBeforeProposalChange(tx, actor.tenantId, current.id);
 const approved=p.status==="APPROVED"||p.status==="ISSUED";
 const [updated]=await tx.update(enquiryProposals).set({status:p.status,approvedRevision:approved?current.revision:null,approvedBy:approved?(current.approvedBy??actor.userId!):null,approvedAt:approved?(current.approvedAt??new Date()):null,updatedAt:new Date()}).where(and(eq(enquiryProposals.tenantId,actor.tenantId),eq(enquiryProposals.id,current.id))).returning();
 await recordAuditEvent(tx,{tenantId:actor.tenantId,actorType:"user",actorId:actor.userId!,eventType:"commercial.proposal_status_changed",targetType:"enquiry_proposal",targetId:current.id,metadata:{revision:current.revision,from:current.status,to:p.status}});return updated;
 });
}

const AcceptanceInputSchema = z.object({
  expectedRevision: z.number().int().positive(),
  acceptedAt: z.iso.datetime(),
  evidenceReference: z.string().trim().min(1).max(300),
}).strict();

export async function recordProposalAcceptance(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  enquiryId: string,
  input: unknown,
) {
  z.uuid().parse(enquiryId);
  const details = AcceptanceInputSchema.parse(input);
  const acceptedAt = new Date(details.acceptedAt);

  return context(db, actor, async (tx) => {
    await requireCommercialAdmin(tx, actor, true);
    const enquiry = await lockedEnquiry(tx, actor, enquiryId);
    if (enquiry.isVerificationTest || ["SPAM", "CLOSED"].includes(enquiry.status)) {
      throw new ConflictError("Only active customer enquiries can record acceptance.");
    }

    const [proposal] = await tx.select().from(enquiryProposals).where(and(
      eq(enquiryProposals.tenantId, actor.tenantId),
      eq(enquiryProposals.enquiryId, enquiryId),
    ));
    if (!proposal) throw new NotFoundError("Proposal not found.");
    if (proposal.revision !== details.expectedRevision || proposal.status !== "ISSUED") {
      throw new ConflictError("Reload the current issued proposal before recording acceptance.");
    }

    if (await hasPortalBilling(tx, actor.tenantId, proposal.id)) {
      throw new ConflictError("This quotation must be accepted through the client billing workspace.");
    }
    const existing = await findAcceptance(tx, actor.tenantId, proposal.id);
    if (existing) {
      if (existing.acceptedAt.getTime() === acceptedAt.getTime() &&
          existing.evidenceReference === details.evidenceReference) return existing;
      throw new ConflictError("Acceptance has already been recorded.");
    }

    const [version] = await tx.select().from(proposalVersions).where(and(
      eq(proposalVersions.tenantId, actor.tenantId),
      eq(proposalVersions.proposalId, proposal.id),
      eq(proposalVersions.revision, proposal.revision),
    ));
    if (!version) throw new ConflictError("Proposal snapshot missing.");
    const expiresAt = new Date(ProposalInputSchema.parse(version.snapshot.input).expiresAt);
    if (acceptedAt < proposal.updatedAt || acceptedAt >= expiresAt || acceptedAt > new Date()) {
      throw new ValidationError("Acceptance must occur after issue, before expiry, and at or before the current time.");
    }

    const [record] = await tx.insert(proposalAcceptances).values({
      tenantId: actor.tenantId,
      proposalId: proposal.id,
      revision: proposal.revision,
      acceptedAt,
      evidenceReference: details.evidenceReference,
      recordedBy: actor.userId!,
    }).returning();
    await recordAuditEvent(tx, {
      tenantId: actor.tenantId,
      actorType: "user",
      actorId: actor.userId!,
      eventType: "commercial.proposal_acceptance_recorded",
      targetType: "enquiry_proposal",
      targetId: proposal.id,
      metadata: { revision: proposal.revision, acceptedAt: acceptedAt.toISOString() },
    });
    return record!;
  });
}
