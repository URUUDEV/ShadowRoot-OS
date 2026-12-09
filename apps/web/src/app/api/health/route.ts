import { NextResponse } from "next/server";
import { isObservabilityInitialized } from "@shadowroot/observability";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const environment = process.env.APP_ENV ?? "development";
  return NextResponse.json(
    {
      status: "ok",
      service: "shadowroot-web",
      environment,
      telemetryInitialized: isObservabilityInitialized(),
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
