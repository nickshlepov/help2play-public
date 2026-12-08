"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type PageStatus = "checking" | "ready" | "enrolling" | "enrolled" | "blocked";

type Props = { accountLabel: string };

export default function MfaSetupClient({ accountLabel }: Props) {
  const [status, setStatus] = useState<PageStatus>("checking");
  const [message, setMessage] = useState("Checking your signed-in account…");
  const [qrCode, setQrCode] = useState("");
  const [secret, setSecret] = useState("");
  const [factorId, setFactorId] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [aal, setAal] = useState<string | null>(null);

  const inspectSession = useCallback(async () => {
    setStatus("checking");
    setMessage("Checking your signed-in account…");

    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      setStatus("blocked");
      setMessage("You must sign in to the Help2Play administrator account before opening this page.");
      return;
    }

    const [{ data: factorData, error: factorError }, { data: aalData, error: aalError }] =
      await Promise.all([
        supabase.auth.mfa.listFactors(),
        supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      ]);

    if (factorError || aalError) {
      setStatus("blocked");
      setMessage(factorError?.message || aalError?.message || "Unable to inspect MFA status.");
      return;
    }

    setAal(aalData.currentLevel);

    const verifiedTotp = factorData.all.find(
      (factor) => factor.factor_type === "totp" && factor.status === "verified",
    );
    if (verifiedTotp) {
      setStatus("enrolled");
      setMessage("A verified authenticator factor already exists for this account.");
      return;
    }

    // Supabase lists pending TOTP factors in `all`, not in the verified-only `totp` collection.
    // Remove abandoned pending factors before creating a new one with the same friendly name.
    const pendingTotp = factorData.all.filter(
      (factor) => factor.factor_type === "totp" && factor.status === "unverified",
    );

    for (const factor of pendingTotp) {
      const { error: cleanupError } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
      if (cleanupError) {
        setStatus("blocked");
        setMessage(`Unable to clear an unfinished authenticator setup: ${cleanupError.message}`);
        return;
      }
    }

    setStatus("ready");
    setMessage(
      pendingTotp.length > 0
        ? "An unfinished authenticator setup was safely cleared. You can now enrol an authenticator."
        : `Administrator account confirmed (${accountLabel}). You can now enrol an authenticator.`,
    );
  }, [accountLabel]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void inspectSession();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [inspectSession]);

  async function beginEnrollment() {
    setBusy(true);
    setMessage("Generating your authenticator setup…");

    try {
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "Help2Play administrator authenticator",
      });

      if (error || !data) {
        setMessage(error?.message || "Unable to start authenticator enrollment.");
        return;
      }

      setFactorId(data.id);
      setQrCode(data.totp.qr_code);
      setSecret(data.totp.secret);
      setStatus("enrolling");
      setMessage("Scan the QR code with your authenticator app, then enter the six-digit code it generates.");
    } catch {
      setMessage("A network error prevented authenticator setup. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyEnrollment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!factorId || !/^\d{6}$/.test(verificationCode)) {
      setMessage("Enter the current six-digit code from your authenticator app.");
      return;
    }

    setBusy(true);
    setMessage("Verifying your authenticator code…");

    try {
      const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
        factorId,
        code: verificationCode,
      });

      if (verifyError) {
        setMessage(verifyError.message);
        return;
      }

      const { data: aalData, error: aalError } =
        await supabase.auth.mfa.getAuthenticatorAssuranceLevel();

      setVerificationCode("");
      setQrCode("");
      setSecret("");

      if (aalError) {
        setMessage(`Authenticator enrolled, but the session assurance check failed: ${aalError.message}`);
        setStatus("enrolled");
        return;
      }

      setAal(aalData.currentLevel);
      setStatus("enrolled");
      setMessage(
        aalData.currentLevel === "aal2"
          ? "Authenticator successfully enrolled. This session is now AAL2."
          : `Authenticator enrolled, but the current session reports ${aalData.currentLevel ?? "an unknown level"}, not AAL2. Do not proceed with administrator assignment yet.`,
      );
    } catch {
      setMessage("A network error prevented verification. Your setup may still be pending; check the account status before retrying.");
    } finally {
      setBusy(false);
    }
  }

  const aalConfirmed = aal === "aal2";

  return (
    <main className="min-h-screen bg-[#f4f8fc] px-5 py-12 text-[#142642]">
      <section className="mx-auto max-w-xl rounded-2xl border border-[#d6e4fb] bg-white p-6 shadow-sm sm:p-8">
        <p className="text-sm font-bold uppercase tracking-wider text-[#2864c5]">Help2Play security</p>
        <h1 className="mt-2 text-2xl font-extrabold">Administrator authenticator setup</h1>
        <p className="mt-3 text-sm leading-6 text-[#355174]">
          This controlled enrollment page is available only to a registered Help2Play administrator who does not currently have a verified authenticator ({accountLabel}). Keep the QR code and setup key private.
        </p>

        <div className="mt-6 rounded-lg bg-[#f4f8fc] p-4 text-sm" role="status" aria-live="polite">
          <p className="font-semibold">{message}</p>
          {aal && <p className="mt-2">Current session assurance: <strong>{aal.toUpperCase()}</strong></p>}
        </div>

        {status === "ready" && (
          <button
            type="button"
            onClick={beginEnrollment}
            disabled={busy}
            className="mt-6 w-full rounded-full bg-[#2864c5] px-5 py-3 font-bold text-white disabled:opacity-60"
          >
            {busy ? "Preparing…" : "Set up authenticator"}
          </button>
        )}

        {status === "enrolling" && (
          <div className="mt-6">
            <h2 className="text-lg font-bold">1. Scan this QR code</h2>
            <div className="mt-3 flex justify-center rounded-xl border border-[#d6e4fb] bg-white p-4">
              {/* Supabase returns a data URL containing its QR-code SVG. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qrCode} alt="Authenticator enrollment QR code" className="h-56 w-56" />
            </div>
            <details className="mt-4 rounded-lg border border-[#d6e4fb] p-3">
              <summary className="cursor-pointer font-semibold">Can&apos;t scan? Show setup key</summary>
              <p className="mt-2 break-all font-mono text-sm">{secret}</p>
              <p className="mt-2 text-xs text-[#805b16]">Treat this key like a password. Do not send it to anyone or save it in screenshots.</p>
            </details>

            <form onSubmit={verifyEnrollment} className="mt-6">
              <label htmlFor="totp-code" className="block text-sm font-bold">2. Enter the six-digit authenticator code</label>
              <input
                id="totp-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                value={verificationCode}
                onChange={(event) => setVerificationCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="000000"
                className="mt-2 w-full rounded-lg border border-[#c7d5e8] px-4 py-3 text-center text-2xl tracking-[0.4em] outline-none focus:border-[#2864c5]"
                required
              />
              <button
                type="submit"
                disabled={busy || verificationCode.length !== 6}
                className="mt-4 w-full rounded-full bg-[#2864c5] px-5 py-3 font-bold text-white disabled:opacity-60"
              >
                {busy ? "Verifying…" : "Verify and enable MFA"}
              </button>
            </form>
          </div>
        )}

        {status === "enrolled" && (
          <div className={`mt-6 rounded-lg border p-4 text-sm ${aalConfirmed ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50"}`}>
            <p className={`font-bold ${aalConfirmed ? "text-emerald-900" : "text-amber-900"}`}>
              {aalConfirmed ? "Authenticator verified — AAL2 active" : "Authenticator exists — AAL2 not confirmed"}
            </p>
            <p className={`mt-1 ${aalConfirmed ? "text-emerald-800" : "text-amber-800"}`}>
              Current assurance level: <strong>{aal?.toUpperCase() ?? "Unknown"}</strong>
            </p>
            <p className={`mt-2 ${aalConfirmed ? "text-emerald-800" : "text-amber-800"}`}>
              {aalConfirmed
                ? "The current session has reached AAL2. Do not assign administrator privileges until the remaining login and recovery steps are complete."
                : "Do not proceed with administrator activation until a step-up challenge has established AAL2."}
            </p>
          </div>
        )}

        {status === "blocked" && (
          <button
            type="button"
            onClick={inspectSession}
            disabled={busy}
            className="mt-6 rounded-full border border-[#c7d5e8] px-5 py-3 font-semibold disabled:opacity-60"
          >
            {busy ? "Checking…" : "Check account again"}
          </button>
        )}
      </section>
    </main>
  );
}
