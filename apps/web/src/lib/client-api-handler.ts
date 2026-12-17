import "server-only";
import {NextResponse,type NextRequest} from "next/server";
import {ZodError} from "zod";
import {AuthenticationError} from "@shadowroot/auth/server";
import {DomainError,RedisSlidingWindowRateLimiter,type ClientPrincipal} from "@shadowroot/core";
import {resolveClientSession} from "./client-session";
import {getServerRedis} from "./server-services";
const limiter=new RedisSlidingWindowRateLimiter({getRedis:()=>getServerRedis(),keyPrefix:"shadowroot:client-api",maxFallbackKeys:5000});
export function withClientApiHandler(fn:(c:ClientPrincipal,request:NextRequest)=>Promise<NextResponse>){return async(request:NextRequest)=>{const correlationId=crypto.randomUUID();try{const c=await resolveClientSession(),decision=await limiter.check(`${c.userId}:${request.nextUrl.pathname}`,{windowMs:60000,maxRequests:60});if(!decision.allowed)return NextResponse.json({error:"Please wait before trying again."},{status:429,headers:{"Cache-Control":"no-store"}});const response=await fn(c,request);response.headers.set("Cache-Control","no-store");response.headers.set("X-Correlation-Id",correlationId);return response;}catch(error){const status=error instanceof AuthenticationError?401:error instanceof DomainError?error.statusCode:error instanceof ZodError?400:500;return NextResponse.json({error:error instanceof DomainError?error.message:status===401?"Sign in with an approved client account.":status===400?"Check the form values.":"Unable to complete this request.",correlationId},{status,headers:{"Cache-Control":"no-store"}});}};}
