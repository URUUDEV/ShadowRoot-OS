import { createHmac, randomUUID } from "node:crypto";

const DEFAULT_INTAKE_URL =
  "https://shadowroot-os-preview.vercel.app/api/v1/intake/website-submissions";

async function postSignedIntake(
  intakeUrl: string,
  secret: string,
  idempotencyKey: string,
  rawBody: string
): Promise<{ status: number; body: Record<string, unknown> }> {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const digest = createHmac("sha256", Buffer.from(secret, "utf8"))
    .update(Buffer.from(`${timestamp}.`, "utf8"))
    .update(Buffer.from(rawBody, "utf8"))
    .digest("hex");

  const response = await fetch(intakeUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shadowroot-Timestamp": timestamp,
      "X-Shadowroot-Idempotency-Key": idempotencyKey,
      "X-Shadowroot-Signature": `v1=${digest}`,
    },
    body: rawBody,
  });

  const text = await response.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = { rawText: text.slice(0, 300) };
  }
  return { status: response.status, body: json };
}

async function main(): Promise<void> {
  const secret =
    process.env.WEBSITE_INTAKE_SECRET ??
    process.env.SHADOWROOT_WEBSITE_INTAKE_SECRET;
  if (!secret || secret.length < 32) {
    console.error(
      "Missing or short WEBSITE_INTAKE_SECRET / SHADOWROOT_WEBSITE_INTAKE_SECRET (>= 32 chars required)."
    );
    process.exit(1);
  }

  const intakeUrl = process.env.OS_INTAKE_URL ?? DEFAULT_INTAKE_URL;
  const idempotencyKey = randomUUID();
  const payload = {
    idempotencyKey,
    submissionType: "GENERAL_INQUIRY",
    fullName: "Phase 1 Smoke Verifier",
    email: "smoke-verifier@shadowroot.sec",
    company: "Shadowroot Security Technology",
    subject: "Phase 1 Live Intake Contract Verification",
    message:
      "Automated smoke check for frozen shadowroot.website-intake.v1 endpoint and idempotent retry semantics.",
    sourcePath: "/contact/",
    submittedAt: new Date().toISOString(),
  };

  const rawBody = JSON.stringify(payload);

  const first = await postSignedIntake(
    intakeUrl,
    secret,
    idempotencyKey,
    rawBody
  );
  if (first.status !== 201 || first.body.received !== true) {
    console.error("Initial signed submission failed:", {
      url: intakeUrl,
      status: first.status,
      body: first.body,
    });
    process.exit(1);
  }

  const second = await postSignedIntake(
    intakeUrl,
    secret,
    idempotencyKey,
    rawBody
  );
  if (
    second.status !== 200 ||
    second.body.received !== true ||
    second.body.duplicate !== true
  ) {
    console.error("Idempotent retry verification failed:", {
      url: intakeUrl,
      status: second.status,
      body: second.body,
    });
    process.exit(1);
  }

  console.log(
    JSON.stringify({
      status: "verified",
      url: intakeUrl,
      submissionId: first.body.submissionId ?? null,
      reference: first.body.reference ?? null,
      idempotentRetryVerified: true,
    })
  );
}

main().catch((err) => {
  console.error(
    "Website intake verification failed:",
    err instanceof Error ? err.message : err
  );
  process.exit(1);
});
