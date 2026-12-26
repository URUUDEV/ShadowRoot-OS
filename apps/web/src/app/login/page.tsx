"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createShadowrootBrowserAuthClient } from "@shadowroot/auth/browser";
import { BrandLockup } from "@/components/visuals/brand-lockup";

const inputClassName =
  "h-12 w-full rounded-md border border-slate-500 bg-graphite px-3.5 text-base text-platinum";

const submitClassName =
  "min-h-12 w-full rounded-md bg-emerald-accent px-4 py-2 text-sm font-semibold text-obsidian transition-colors hover:bg-emerald-accent/90 disabled:cursor-not-allowed disabled:bg-steel disabled:text-slate-300 motion-reduce:transition-none";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [factorId, setFactorId] = useState<string | null>(null);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const totpInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (factorId) totpInput.current?.focus();
  }, [factorId]);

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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen flex-col bg-obsidian supports-[height:100svh]:min-h-svh lg:grid lg:grid-cols-[minmax(0,0.86fr)_minmax(0,1.14fr)] lg:grid-rows-[auto_1fr]">
      <header className="mx-auto w-full max-w-lg px-5 pt-6 pb-5 sm:px-10 lg:col-start-1 lg:row-start-1 lg:px-12 lg:pt-10">
        <Link href="/" className="inline-flex min-h-11 items-center rounded-sm align-top">
          <BrandLockup />
        </Link>
      </header>

      <div
        aria-hidden="true"
        className="relative mx-5 h-[clamp(6rem,26vw,9rem)] overflow-hidden rounded-xl border border-steel bg-[#0B1118] sm:mx-auto sm:w-full sm:max-w-[27rem] lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:my-4 lg:mr-4 lg:ml-0 lg:h-auto lg:w-auto lg:max-w-none"
      >
        <picture className="absolute inset-0 block">
          <source media="(min-width: 64rem)" srcSet="/brand/sign-in-desktop.svg" />
          <img
            src="/brand/sign-in-mobile.svg"
            alt=""
            width={880}
            height={256}
            className="block h-full w-full object-cover lg:object-contain"
          />
        </picture>
      </div>

      <section
        aria-labelledby="sign-in-heading"
        className="mx-auto w-full max-w-lg px-5 pt-7 pb-10 sm:px-10 lg:col-start-1 lg:row-start-2 lg:self-center lg:px-12 lg:pt-10 lg:pb-24"
      >
        <div className="mb-7">
          <h1 id="sign-in-heading" className="text-3xl font-semibold tracking-tight text-platinum sm:text-4xl">
            {factorId ? "Verify your sign-in" : "Sign in"}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            {factorId
              ? "Enter the six-digit code from your authenticator app."
              : "Use your work account to access your workspace."}
          </p>
        </div>

        {!isConfigured && (
          <p className="mb-5 rounded-md border border-amber-500/40 bg-amber-950/40 p-3 text-sm leading-relaxed text-amber-200">
            Sign-in is unavailable for this environment. Contact your workspace administrator.
          </p>
        )}

        {error && (
          <p role="alert" className="mb-5 rounded-md border border-rose-500/40 bg-rose-950/50 p-3 text-sm leading-relaxed break-words text-rose-200">
            {error}
          </p>
        )}

        {!factorId ? (
          <form onSubmit={(e) => void handlePasswordSignIn(e)} aria-busy={loading} className="space-y-5">
            <div>
              <label htmlFor="email" className="mb-2 block text-sm font-medium text-platinum">Work email</label>
              <input
                id="email"
                type="email"
                name="email"
                autoComplete="username"
                autoCapitalize="none"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClassName}
              />
            </div>

            <div>
              <label htmlFor="password" className="mb-2 block text-sm font-medium text-platinum">Password</label>
              <input
                id="password"
                type="password"
                name="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputClassName}
              />
            </div>

            <button type="submit" disabled={loading || !isConfigured} className={submitClassName}>
              {loading ? "Signing in…" : "Sign in"}
            </button>
          </form>
        ) : (
          <form onSubmit={(e) => void handleMfaVerify(e)} aria-busy={loading} className="space-y-5">
            <div>
              <label htmlFor="totp" className="mb-2 block text-sm font-medium text-platinum">Verification code</label>
              <input
                ref={totpInput}
                id="totp"
                type="text"
                name="totp"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                className={`${inputClassName} font-mono tracking-widest`}
              />
            </div>
            <button type="submit" disabled={loading} className={submitClassName}>
              {loading ? "Verifying…" : "Verify code"}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
