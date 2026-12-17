import "server-only";
import { AuthenticationError } from "@shadowroot/auth/server";
import {
  DomainError,
  RateLimitExceededError,
  RedisSlidingWindowRateLimiter,
  type ActorPrincipal,
} from "@shadowroot/core";
import { createLogger } from "@shadowroot/observability";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import {
  resolveAuthenticatedSession,
  sessionToActorPrincipal,
  type AuthenticatedSession,
} from "./auth-session";
import { getServerRedis } from "./server-services";

const apiLimiter = new RedisSlidingWindowRateLimiter({
  getRedis: () => getServerRedis(),
  keyPrefix: "shadowroot:api-rl",
  maxFallbackKeys: 5000,
});
const logger = createLogger("shadowroot-api");

export function withApiHandler(
  handler: (params: {
    request: NextRequest;
    session: AuthenticatedSession;
    actor: ActorPrincipal;
  }) => Promise<NextResponse>,
  options?: { maxRequestsPerMinute?: number; redactErrorDetails?: boolean }
) {
  return async function routeHandler(request: NextRequest): Promise<NextResponse> {
    const correlationId = crypto.randomUUID();
    const ipAddress =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      "unknown";
    const userAgent = request.headers.get("user-agent") ?? "unknown";

    try {
      const session = await resolveAuthenticatedSession();

      const rateDecision = await apiLimiter.check(
        `${session.userId}:${request.nextUrl.pathname}`,
        {
          windowMs: 60_000,
          maxRequests: options?.maxRequestsPerMinute ?? 120,
        }
      );

      if (!rateDecision.allowed) {
        throw new RateLimitExceededError(rateDecision.resetAtMs);
      }

      const actor = sessionToActorPrincipal(session, { ipAddress, userAgent });
      const response = await handler({ request, session, actor });
      response.headers.set("Cache-Control", "no-store");
      response.headers.set("X-Correlation-Id", correlationId);
      response.headers.set(
        "X-RateLimit-Remaining",
        String(rateDecision.remaining)
      );
      return response;
    } catch (error) {
      if (error instanceof AuthenticationError) {
        return NextResponse.json(
          { error: error.message, code: "UNAUTHENTICATED", correlationId },
          { status: 401, headers: { "Cache-Control": "no-store" } }
        );
      }
      if (error instanceof DomainError) {
        return NextResponse.json(
          { error: error.message, code: error.code, correlationId },
          {
            status: error.statusCode,
            headers: { "Cache-Control": "no-store" },
          }
        );
      }
      if (error instanceof ZodError) {
        return NextResponse.json(
          {
            error: "Input validation failed.",
            code: "VALIDATION_ERROR",
            issues: error.issues.map((i) => ({
              path: i.path.join("."),
              message: i.message,
            })),
            correlationId,
          },
          { status: 400, headers: { "Cache-Control": "no-store" } }
        );
      }

      const cause = error instanceof Error ? error.cause : undefined;
      const databaseCode =
        cause && typeof cause === "object" && "code" in cause &&
        typeof cause.code === "string" && /^[0-9A-Z]{5}$/.test(cause.code)
          ? cause.code
          : undefined;
      const databaseConstraint =
        cause && typeof cause === "object" && "constraint_name" in cause &&
        typeof cause.constraint_name === "string" &&
        /^agents_sprint[12]_[a-z_]+_chk$/.test(cause.constraint_name)
          ? cause.constraint_name
          : undefined;

      logger.error("Unhandled API error", {
        databaseCode,
        databaseConstraint,
        correlationId,
        path: request.nextUrl.pathname,
        error: error instanceof Error ? (options?.redactErrorDetails ? error.name : error.message) : "unknown",
      });

      // Never leak stack traces, SQL strings, or secret values to clients
      return NextResponse.json(
        {
          error: "Internal server error.",
          code: "INTERNAL_ERROR",
          correlationId,
        },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }
  };
}
