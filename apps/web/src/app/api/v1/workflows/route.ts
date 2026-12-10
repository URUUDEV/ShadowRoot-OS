import { dispatchWorkflowRun, listWorkflowRuns } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase, getServerServices } from "@/lib/server-services";

export const GET = withApiHandler(async ({ actor }) => {
  const { dbHandle } = getServerDatabase();
  const runs = await listWorkflowRuns(dbHandle.db, actor);
  return NextResponse.json({ runs });
});

export const POST = withApiHandler(async ({ request, actor }) => {
  const body = await request.json();
  const { dbHandle, agentQueue } = getServerServices();
  const result = await dispatchWorkflowRun(
    dbHandle.db,
    actor,
    body,
    async (jobPayload) => {
      const job = await agentQueue.add(
        jobPayload.requestedAction,
        jobPayload,
        { jobId: jobPayload.correlationId }
      );
      return job.id;
    }
  );
  return NextResponse.json(result, { status: 201 });
});
