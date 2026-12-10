"use client";

import { createShadowrootBrowserAuthClient } from "@shadowroot/auth/browser";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Badge, Panel } from "@/components/ui/primitives";

interface TotpFactorSummary {
  id: string;
  friendlyName: string | null;
  status: string;
}

interface PendingEnrollment {
  factorId: string;
  qrCode: string;
  secret: string;
}

export function MfaEnrollmentPanel({
  currentAal,
}: {
  currentAal: "aal1" | "aal2";
}) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const isConfigured = Boolean(supabaseUrl && supabaseAnonKey);

  const [aal, setAal] = useState<"aal1" | "aal2">(currentAal);
  const [verifiedFactors, setVerifiedFactors] = useState<TotpFactorSummary[]>(
    []
  );
  const [pendingEnrollment, setPendingEnrollment] =
    useState<PendingEnrollment | null>(null);
  const [code, setCode] = useState("");
  const [stepUpCode, setStepUpCode] = useState("");
  const [loadingState, setLoadingState] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const refreshFactors = useCallback(async () => {
    if (!supabaseUrl || !supabaseAnonKey) {
      setLoadingState(false);
      return;
    }

    setLoadingState(true);
    try {
      const supabase = createShadowrootBrowserAuthClient({
        supabaseUrl,
        supabaseAnonKey,
      });
      const [factorsRes, aalRes] = await Promise.all([
        supabase.auth.mfa.listFactors(),
        supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      ]);

      if (factorsRes.error) {
        setError(factorsRes.error.message);
      } else {
        const totpVerified = (factorsRes.data?.totp ?? [])
          .filter((f) => f.status === "verified")
          .map((f) => ({
            id: f.id,
            friendlyName: f.friendly_name ?? null,
            status: f.status,
          }));
        setVerifiedFactors(totpVerified);
      }

      if (!aalRes.error && aalRes.data?.currentLevel === "aal2") {
        setAal("aal2");
      } else if (!aalRes.error && aalRes.data?.currentLevel === "aal1") {
        setAal("aal1");
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to inspect MFA factors."
      );
    } finally {
      setLoadingState(false);
    }
  }, [supabaseUrl, supabaseAnonKey]);

  useEffect(() => {
    void refreshFactors();
  }, [refreshFactors]);

  async function handleStartEnrollment() {
    if (!supabaseUrl || !supabaseAnonKey) return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const supabase = createShadowrootBrowserAuthClient({
        supabaseUrl,
        supabaseAnonKey,
      });

      const { data: existingFactors } = await supabase.auth.mfa.listFactors();
      const staleUnverified = (existingFactors?.all ?? []).filter(
        (f) => f.factor_type === "totp" && f.status === "unverified"
      );
      for (const stale of staleUnverified) {
        await supabase.auth.mfa.unenroll({ factorId: stale.id });
      }

      const { data, error: enrollErr } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "Shadowroot OS Authenticator",
      });

      if (enrollErr || !data) {
        setError(enrollErr?.message ?? "Failed to initialize TOTP enrollment.");
        return;
      }

      const qr = data.totp.qr_code;
      if (!qr.startsWith("data:image/svg+xml")) {
        setError("Authenticator QR payload failed validation.");
        return;
      }

      setPendingEnrollment({
        factorId: data.id,
        qrCode: qr,
        secret: data.totp.secret,
      });
      setCode("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to start MFA enrollment."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyEnrollment(e: FormEvent) {
    e.preventDefault();
    if (!supabaseUrl || !supabaseAnonKey || !pendingEnrollment) return;
    setBusy(true);
    setError(null);
    try {
      const supabase = createShadowrootBrowserAuthClient({
        supabaseUrl,
        supabaseAnonKey,
      });
      const { data: challenge, error: chErr } =
        await supabase.auth.mfa.challenge({
          factorId: pendingEnrollment.factorId,
        });
      if (chErr || !challenge) {
        setError(chErr?.message ?? "Failed to create MFA challenge.");
        return;
      }

      const { error: verifyErr } = await supabase.auth.mfa.verify({
        factorId: pendingEnrollment.factorId,
        challengeId: challenge.id,
        code: code.trim(),
      });
      if (verifyErr) {
        setError(verifyErr.message);
        return;
      }

      setStatusMessage("TOTP authenticator verified. Reloading AAL2 session...");
      window.location.reload();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to verify TOTP code."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleStepUpVerify(e: FormEvent) {
    e.preventDefault();
    const targetFactor = verifiedFactors[0];
    if (!supabaseUrl || !supabaseAnonKey || !targetFactor) return;
    setBusy(true);
    setError(null);
    try {
      const supabase = createShadowrootBrowserAuthClient({
        supabaseUrl,
        supabaseAnonKey,
      });
      const { data: challenge, error: chErr } =
        await supabase.auth.mfa.challenge({
          factorId: targetFactor.id,
        });
      if (chErr || !challenge) {
        setError(chErr?.message ?? "Failed to challenge enrolled TOTP.");
        return;
      }

      const { error: verifyErr } = await supabase.auth.mfa.verify({
        factorId: targetFactor.id,
        challengeId: challenge.id,
        code: stepUpCode.trim(),
      });
      if (verifyErr) {
        setError(verifyErr.message);
        return;
      }

      setStatusMessage("Session elevated to AAL2. Reloading...");
      window.location.reload();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to elevate session to AAL2."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleUnenroll(factorId: string) {
    if (!supabaseUrl || !supabaseAnonKey) return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const supabase = createShadowrootBrowserAuthClient({
        supabaseUrl,
        supabaseAnonKey,
      });
      const { error: unenrollErr } = await supabase.auth.mfa.unenroll({
        factorId,
      });
      if (unenrollErr) {
        setError(unenrollErr.message);
        return;
      }
      setPendingEnrollment(null);
      setStatusMessage("Authenticator removed.");
      await refreshFactors();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to remove authenticator."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel
      title="Operator Multi-Factor Authentication (TOTP / AAL2)"
      subtitle="Privileged mutations (agent permissions, approvals, role edits, tenant policies) require AAL2 verification."
    >
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
        <Badge tone={aal === "aal2" ? "emerald" : "amber"}>
          Session Assurance: {aal.toUpperCase()}
        </Badge>
        <Badge tone={verifiedFactors.length > 0 ? "emerald" : "neutral"}>
          {verifiedFactors.length > 0
            ? `${verifiedFactors.length} Verified TOTP Factor`
            : "No TOTP Enrolled"}
        </Badge>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-3 rounded border border-rose-500/40 bg-rose-950/50 p-2.5 text-xs text-rose-200"
        >
          {error}
        </div>
      )}

      {statusMessage && (
        <div className="mb-3 rounded border border-[#00D9A0]/40 bg-[#00D9A0]/10 p-2.5 text-xs text-[#00D9A0]">
          {statusMessage}
        </div>
      )}

      {!isConfigured ? (
        <p className="text-xs text-slate-400">
          Supabase public authentication environment variables are not configured.
        </p>
      ) : loadingState ? (
        <p className="text-xs text-slate-400">Inspecting Supabase MFA factors...</p>
      ) : (
        <div className="space-y-4 text-xs">
          {verifiedFactors.length > 0 && (
            <div className="space-y-2">
              {verifiedFactors.map((factor) => (
                <div
                  key={factor.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#070b12] p-3"
                >
                  <div>
                    <p className="font-medium text-slate-100">
                      {factor.friendlyName ?? "Authenticator App (TOTP)"}
                    </p>
                    <p className="font-mono text-[11px] text-slate-400">
                      Factor ID: {factor.id}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleUnenroll(factor.id)}
                    className="rounded border border-slate-700 px-3 py-1.5 text-[11px] text-slate-300 transition-colors hover:border-rose-500/60 hover:text-rose-200 disabled:opacity-50"
                  >
                    Remove Factor
                  </button>
                </div>
              ))}
            </div>
          )}

          {verifiedFactors.length > 0 && aal === "aal1" && (
            <form
              onSubmit={(e) => void handleStepUpVerify(e)}
              className="flex flex-wrap items-end gap-3 rounded-lg border border-amber-500/30 bg-amber-950/20 p-3"
            >
              <div className="min-w-[200px] flex-1">
                <label
                  htmlFor="mfa-stepup-code"
                  className="mb-1 block text-[11px] font-medium text-amber-200"
                >
                  Elevate current session to AAL2 with your 6-digit TOTP code
                </label>
                <input
                  id="mfa-stepup-code"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  required
                  value={stepUpCode}
                  onChange={(e) => setStepUpCode(e.target.value)}
                  placeholder="000000"
                  className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 font-mono text-sm tracking-widest text-[#E8EDF2]"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#38BDF8] px-4 py-2 text-xs font-semibold text-[#080B10] transition-colors hover:bg-[#38BDF8]/90 disabled:opacity-50"
              >
                {busy ? "Verifying..." : "Verify & Elevate to AAL2"}
              </button>
            </form>
          )}

          {pendingEnrollment && (
            <div className="space-y-3 rounded-lg border border-[#26313D] bg-[#070b12] p-4">
              <p className="font-medium text-slate-100">
                Scan this QR code with your authenticator app (1Password, Google Authenticator, Authy), then enter the 6-digit code to activate AAL2.
              </p>
              <div className="flex flex-wrap items-start gap-4">
                <img
                  src={pendingEnrollment.qrCode}
                  alt="Shadowroot OS TOTP QR Code"
                  className="h-44 w-44 rounded-lg bg-white p-2"
                />
                <div className="min-w-[220px] flex-1 space-y-2">
                  <p className="text-[11px] text-slate-400">
                    Manual setup key (Base32):
                  </p>
                  <div className="select-all rounded border border-[#26313D] bg-[#080B10] px-3 py-2 font-mono text-[11px] break-all text-[#E8EDF2]">
                    {pendingEnrollment.secret}
                  </div>
                  <form
                    onSubmit={(e) => void handleVerifyEnrollment(e)}
                    className="flex flex-wrap items-end gap-2 pt-2"
                  >
                    <div className="min-w-[150px] flex-1">
                      <label
                        htmlFor="mfa-enroll-code"
                        className="mb-1 block text-[11px] text-slate-300"
                      >
                        6-Digit Verification Code
                      </label>
                      <input
                        id="mfa-enroll-code"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]{6}"
                        required
                        value={code}
                        onChange={(e) => setCode(e.target.value)}
                        placeholder="000000"
                        className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 font-mono text-sm tracking-widest text-[#E8EDF2]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-lg bg-[#00D9A0] px-4 py-2 text-xs font-semibold text-[#080B10] transition-colors hover:bg-[#00D9A0]/90 disabled:opacity-50"
                    >
                      {busy ? "Verifying..." : "Verify & Activate MFA"}
                    </button>
                  </form>
                </div>
              </div>
            </div>
          )}

          {!pendingEnrollment && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleStartEnrollment()}
              className="rounded-lg bg-[#38BDF8] px-4 py-2 text-xs font-semibold text-[#080B10] transition-colors hover:bg-[#38BDF8]/90 disabled:opacity-50"
            >
              {busy
                ? "Initializing..."
                : verifiedFactors.length > 0
                  ? "Enroll Another Authenticator"
                  : "Enroll Authenticator App (TOTP)"}
            </button>
          )}
        </div>
      )}
    </Panel>
  );
}
