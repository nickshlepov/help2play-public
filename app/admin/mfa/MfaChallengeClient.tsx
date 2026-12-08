"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";

type Status = "checking" | "ready" | "missing" | "blocked";

type Props = {
  next: string;
  serverSessionError: boolean;
};

export default function MfaChallengeClient({ next, serverSessionError }: Props) {
  const [status, setStatus] = useState<Status>("checking");
  const [factorId, setFactorId] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Checking administrator verification…");

  useEffect(() => {
    let active = true;

    async function inspect() {
      if (serverSessionError) {
        setStatus("blocked");
        setMessage(
          "The server could not confirm an AAL2 session. Please sign out and sign in again."
        );
        return;
      }

      try {
        const { data: userData, error: userError } = await supabase.auth.getUser();
        if (!active) return;
        if (userError || !userData.user) {
          setStatus("blocked");
          setMessage("Your sign-in session is unavailable. Please sign in again.");
          return;
        }

        const { data: assurance, error: assuranceError } =
          await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        if (!active) return;
        if (assuranceError) {
          setStatus("blocked");
          setMessage("Unable to check session security. Please sign out and try again.");
          return;
        }

        if (assurance.currentLevel === "aal2") {
          window.location.replace(
            `/admin/mfa/complete?next=${encodeURIComponent(next)}`
          );
          return;
        }

        const { data: factors, error: factorsError } =
          await supabase.auth.mfa.listFactors();
        if (!active) return;
        if (factorsError) {
          setStatus("blocked");
          setMessage("Unable to find your authenticator. Please try signing in again.");
          return;
        }

        const verifiedTotp = factors.all.find(
          (factor) => factor.factor_type === "totp" && factor.status === "verified"
        );
        if (!verifiedTotp) {
          setStatus("missing");
          setMessage("No verified authenticator is enrolled for this account.");
          return;
        }

        setFactorId(verifiedTotp.id);
        setStatus("ready");
        setMessage("Enter the six-digit code from your authenticator app.");
      } catch {
        if (!active) return;
        setStatus("blocked");
        setMessage("A network error prevented verification. Please sign out and try again.");
      }
    }

    void inspect();
    return () => { active = false; };
  }, [next, serverSessionError]);

  async function verify(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !factorId || !/^\d{6}$/.test(code)) return;

    setBusy(true);
    setMessage("Verifying your code…");
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId,
        code,
      });
      if (error) {
        setCode("");
        setMessage("Verification failed. Check the current code and try again.");
        return;
      }

      const { data: assurance, error: assuranceError } =
        await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (assuranceError || assurance.currentLevel !== "aal2") {
        setCode("");
        setMessage("The session did not reach AAL2. Please try again or sign out.");
        return;
      }

      window.location.replace(
        `/admin/mfa/complete?next=${encodeURIComponent(next)}`
      );
    } catch {
      setCode("");
      setMessage("A network error occurred. Please retry with a new code.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    const { error } = await supabase.auth.signOut();
    if (error) {
      setBusy(false);
      setMessage("Unable to sign out. Please retry.");
      return;
    }
    window.location.replace("/login");
  }

  return (
    <main className="min-h-screen bg-[#f4f8fc] px-5 py-12 text-[#142642]">
      <section className="mx-auto max-w-md rounded-2xl border border-[#d6e4fb] bg-white p-6 shadow-sm sm:p-8">
        <p className="text-sm font-bold uppercase tracking-wider text-[#2864c5]">
          Help2Play security
        </p>
        <h1 className="mt-2 text-2xl font-extrabold">Administrator verification</h1>
        <p className="mt-4 rounded-lg bg-[#f4f8fc] p-4 text-sm" role="status" aria-live="polite">
          {message}
        </p>

        {status === "ready" && (
          <form onSubmit={verify} className="mt-6">
            <label htmlFor="admin-totp" className="block text-sm font-bold">
              Authenticator code
            </label>
            <input
              id="admin-totp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={code}
              onChange={(event) =>
                setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
              }
              placeholder="000000"
              className="mt-2 w-full rounded-lg border border-[#c7d5e8] px-4 py-3 text-center text-2xl tracking-[0.3em]"
            />
            <button
              type="submit"
              disabled={busy || code.length !== 6}
              className="mt-4 w-full rounded-full bg-[#2864c5] px-4 py-3 font-bold text-white disabled:opacity-60"
            >
              {busy ? "Verifying…" : "Verify and continue"}
            </button>
          </form>
        )}

        {status === "missing" && (
          <Link
            href="/admin/setup"
            className="mt-6 block rounded-full bg-[#2864c5] px-4 py-3 text-center font-bold text-white"
          >
            Set up authenticator
          </Link>
        )}

        <button
          type="button"
          onClick={() => void signOut()}
          disabled={busy}
          className="mt-6 w-full rounded-full border border-[#c7d5e8] px-4 py-3 font-semibold disabled:opacity-60"
        >
          Sign out
        </button>
      </section>
    </main>
  );
}
