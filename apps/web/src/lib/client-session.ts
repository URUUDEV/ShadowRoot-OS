import "server-only";
import {cache} from "react";
import {cookies} from "next/headers";
import {AuthenticationError,createShadowrootServerAuthClient} from "@shadowroot/auth/server";
import {clientContext,ForbiddenError,listClientAccess,type ClientPrincipal} from "@shadowroot/core";
import {users,withUserContext} from "@shadowroot/db";
import {getServerDatabase} from "./server-services";
export const CLIENT_WORKSPACE_COOKIE="sr_client_workspace";
export const resolveClientIdentity=cache(async()=>{
 const supabaseUrl=process.env.NEXT_PUBLIC_SUPABASE_URL,supabaseAnonKey=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;if(!supabaseUrl||!supabaseAnonKey)throw new AuthenticationError("Authentication unavailable.");const store=await cookies(),supabase=createShadowrootServerAuthClient({supabaseUrl,supabaseAnonKey,cookies:{getAll:()=>store.getAll(),setAll:values=>{try{for(const c of values)store.set(c.name,c.value,c.options);}catch{/* Read-only render: middleware refreshes the session. */}}}});const {data:{user},error}=await supabase.auth.getUser();
 if(error||!user||user.is_anonymous||!user.email||!user.email_confirmed_at)throw new AuthenticationError("A verified account is required.");
 const assurance=await supabase.auth.mfa.getAuthenticatorAssuranceLevel();if(assurance.error||!assurance.data||assurance.data.currentLevel!==assurance.data.nextLevel)throw new AuthenticationError("MFA verification is required.");
 const db=getServerDatabase().dbHandle.db;await withUserContext(db,user.id,tx=>tx.insert(users).values({id:user.id,email:user.email!,fullName:typeof user.user_metadata?.full_name==="string"?user.user_metadata.full_name.slice(0,120):"Client"}).onConflictDoUpdate({target:users.id,set:{email:user.email!,lastSignInAt:new Date()}}));return{userId:user.id,verifiedEmail:user.email};
});
export const resolveClientSession=cache(async():Promise<ClientPrincipal>=>{const identity=await resolveClientIdentity(),db=getServerDatabase().dbHandle.db,members=await listClientAccess(db,identity.userId),requested=(await cookies()).get(CLIENT_WORKSPACE_COOKIE)?.value;const ordered=[...members].sort((a,b)=>Number(b.id===requested)-Number(a.id===requested));for(const active of ordered){const client={...identity,tenantId:active.tenantId,clientId:active.clientId,membershipId:active.id};try{await clientContext(db,client,async()=>undefined);return client;}catch(error){if(!(error instanceof ForbiddenError))throw error;}}throw new AuthenticationError('NO_CLIENT_ACCESS');});
export async function clientPageSession(){try{return await resolveClientSession();}catch(error){if(error instanceof AuthenticationError)return null;throw error;}}
