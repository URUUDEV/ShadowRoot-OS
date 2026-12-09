"use client";

import { useEffect, useState, type FormEvent } from "react";
import { createShadowrootBrowserAuthClient } from "@shadowroot/auth/browser";
import BorderGlow from "@/components/react-bits/border-glow";
import ShinyText from "@/components/react-bits/shiny-text";
import { Badge, Panel } from "@/components/ui/primitives";
import { IntelligenceCore } from "@/components/visuals/intelligence-core";
import { SystemGridBackground } from "@/components/visuals/system-grid-background";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [factorId, setFactorId] = useState<string | null>(null);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const reason = new URLSearchParams(window.location.search).get("reason");
    if (reason === "no_tenant") {
      setError(
        "Your Supabase account authenticated, but is not yet assigned to an active Shadowroot OS tenant workspace."
      );
    } else if (reason === "session_error") {
      setError(
        "Signed in, but the server could not verify your workspace session. Check database connectivity or contact an administrator."
      );
    }
  }, []);

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const isConfigured = Boolean(supabaseUrl && supabaseAnonKey);

  async function handlePasswordSignIn(e: FormEvent) {
    e.preventDefault();
    if (!supabaseUrl || !supabaseAnonKey) {
      setError("Supabase public authentication environment variables are missing.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const supabase = createShadowrootBrowserAuthClient({
        supabaseUrl,
        supabaseAnonKey,
      });
      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (signInErr) {
        setError(signInErr.message);
        return;
      }

      const { data: factors } = await supabase.auth.mfa.listFactors();
      const verifiedTotp = factors?.totp?.find((f) => f.status === "verified");
      if (verifiedTotp) {
        const { data: challenge, error: chErr } =
          await supabase.auth.mfa.challenge({ factorId: verifiedTotp.id });
        if (chErr) {
          setError(chErr.message);
          return;
        }
        setFactorId(verifiedTotp.id);
        setChallengeId(challenge.id);
        return;
      }

      window.location.assign("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setLoading(false);
    }
  }

  async function handleMfaVerify(e: FormEvent) {
    e.preventDefault();
    if (!supabaseUrl || !supabaseAnonKey || !factorId || !challengeId) return;
    setLoading(true);
    setError(null);
    try {
      const supabase = createShadowrootBrowserAuthClient({
        supabaseUrl,
        supabaseAnonKey,
      });
      const { error: verifyErr } = await supabase.auth.mfa.verify({
        factorId,
        challengeId,
        code: totpCode.trim(),
      });
      if (verifyErr) {
        setError(verifyErr.message);
        return;
      }
      window.location.assign("/dashboard");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="relative mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <SystemGridBackground />

      <div className="mb-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <IntelligenceCore size="sm" active={false} />
          <div>
            <p className="font-heading text-sm font-semibold tracking-tight text-[#E8EDF2]">
              SHADOWROOT OS
            </p>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#38BDF8]">
              <ShinyText
                text="Operator Access"
                color="#38BDF8"
                shineColor="#E8EDF2"
                speed={5}
                shineWidth={28}
                glow={0}
              />
            </p>
          </div>
        </div>
        <Badge tone="emerald">AAL2 MFA</Badge>
      </div>

      <BorderGlow
        backgroundColor="#121820"
        borderRadius={12}
        glowColor="199 95 60"
        colors={["#38BDF8", "#00D9A0", "#1E293B"]}
        glowIntensity={0.35}
        glowRadius={18}
        fillOpacity={0.05}
        className="w-full"
      >
        <Panel
          title={factorId ? "Verify MFA Factor (AAL2)" : "Operator Authentication"}
          subtitle="Privileged actions require verified MFA session assurance."
          className="border-0 bg-transparent"
        >
        {!isConfigured && (
          <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-950/40 p-3 text-xs text-amber-200">
            Configure <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
            <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> to sign in against a live
            Supabase Auth instance.
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-rose-500/40 bg-rose-950/50 p-3 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        {!factorId ? (
          <form onSubmit={(e) => void handlePasswordSignIn(e)} className="space-y-4">
            <div>
              <label
                htmlFor="email"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Work Email
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-sm text-[#E8EDF2]"
                placeholder="operator@shadowroot.sec"
              />
            </div>

            <div>
              <label
                htmlFor="password"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 text-sm text-[#E8EDF2]"
              />
            </div>

            <button
              type="submit"
              disabled={loading || !isConfigured}
              className="w-full rounded-lg bg-[#00D9A0] px-4 py-2 text-sm font-semibold text-[#080B10] transition-colors hover:bg-[#00D9A0]/90 disabled:opacity-50"
            >
              {loading ? "Signing in..." : "Sign In"}
            </button>
          </form>
        ) : (
          <form onSubmit={(e) => void handleMfaVerify(e)} className="space-y-4">
            <div>
              <label
                htmlFor="totp"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                6-Digit TOTP Code
              </label>
              <input
                id="totp"
                type="text"
                inputMode="numeric"
                pattern="[0-9]{6}"
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                className="w-full rounded-lg border border-[#26313D] bg-[#080B10] px-3 py-2 font-mono text-sm tracking-widest text-[#E8EDF2]"
                placeholder="000000"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-[#38BDF8] px-4 py-2 text-sm font-semibold text-[#080B10] transition-colors hover:bg-[#38BDF8]/90 disabled:opacity-50"
            >
              {loading ? "Verifying..." : "Verify TOTP & Escalate to AAL2"}
            </button>
          </form>
        )}
      </Panel>
      </BorderGlow>
    </main>
  );
}
