"use client";

import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import SiteHeader from "@/components/SiteHeader";

const RESEND_COOLDOWN_SECONDS = 60;

function subscribeToHash(callback: () => void) {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

function getAuthErrorFromHash() {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  return params.get("error_code");
}

function getServerAuthError() {
  return null;
}

function isBannedError(error: { code?: string; message?: string }) {
  return (
    error.code === "user_banned" ||
    error.message?.toLowerCase().includes("banned") === true
  );
}

function PilotStamp() {
  return (
    <div
      className="relative inline-flex max-w-[220px] -rotate-6 flex-col items-center justify-center border-2 border-[#9f2525] px-3 py-1.5 text-center font-mono text-[11px] font-black uppercase leading-tight tracking-[0.12em] text-[#9f2525] opacity-90 shadow-[0_0_0_1px_rgba(159,37,37,0.18)] sm:text-xs"
      aria-label="Pilot 1. For Oak Ridges SC families."
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-[3px] border border-dashed border-[#9f2525]/75"
      />
      <span className="relative z-10 text-[1.15em] tracking-[0.18em]">Pilot 1</span>
      <span className="relative z-10 mt-0.5">For Oak Ridges SC families</span>
    </div>
  );
}

function LoginForm() {
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [token, setToken] = useState("");
  const [resendSeconds, setResendSeconds] = useState(0);
  const [locallySuspended, setLocallySuspended] = useState(false);

  const authError = useSyncExternalStore(
    subscribeToHash,
    getAuthErrorFromHash,
    getServerAuthError
  );

  const suspended =
    locallySuspended ||
    authError === "user_banned" ||
    searchParams.get("error_code") === "user_banned";
  const inactiveSession = searchParams.get("reason") === "inactive";

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setTimeout(
      () => setResendSeconds((seconds) => Math.max(0, seconds - 1)),
      1000
    );
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);

  function getInvitationCode(): string | null {
    const cookie = document.cookie
      .split("; ")
      .find((item) => item.startsWith("help2play_invitation_code="));

    if (!cookie) return null;
    return decodeURIComponent(cookie.split("=").slice(1).join("="));
  }

  async function requestCode(isResend = false) {
    setLoading(true);
    setMessage("");

    const invitationCode = getInvitationCode();
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: {
        ...(invitationCode
          ? {
              data: {
                help2play_invitation_code: invitationCode,
              },
            }
          : {}),
      },
    });

    setLoading(false);

    if (error) {
      if (isBannedError(error)) {
        setLocallySuspended(true);
        return;
      }
      setMessage(
        error.status === 429
          ? "Too many requests. Please wait before requesting another code."
          : error.message
      );
      return;
    }

    setCodeSent(true);
    if (isResend) setToken("");
    setResendSeconds(RESEND_COOLDOWN_SECONDS);
    setMessage(isResend ? "A new sign-in code has been sent." : "");
  }

  async function handleEmailSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    await requestCode();
  }

  async function handleCodeSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!/^\d{6}$/.test(token)) {
      setMessage("Enter the six-digit code from your email.");
      return;
    }

    setLoading(true);
    setMessage("");

    const { error } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token,
      type: "email",
    });

    setLoading(false);

    if (error) {
      if (isBannedError(error)) {
        setLocallySuspended(true);
        return;
      }
      setMessage(
        error.code === "otp_expired"
          ? "This code is invalid or has expired. Check the latest email, or request a new code."
          : error.status === 429
            ? "Too many attempts. Please wait before trying again."
            : "That code could not be verified. Check it and try again, or request a new code."
      );
      return;
    }

    const next = searchParams.get("next") || "/";
    window.location.assign(
      `/auth/callback?next=${encodeURIComponent(next)}`
    );
  }

  function changeEmail() {
    setCodeSent(false);
    setToken("");
    setMessage("");
    setResendSeconds(0);
  }

  return (
    <main className="min-h-screen bg-[#f4f8fc] px-6 py-12 text-[#142642]">
      <div className="mx-auto max-w-md">
        <Link href="/" className="font-bold text-[#2864c5]">
          ← Back to Help2Play
        </Link>

        {!suspended && (
          <div className="mt-7 flex justify-end pr-2 sm:mt-8 sm:pr-0">
            <PilotStamp />
          </div>
        )}

        {suspended ? (
          <div className="mt-8 rounded-2xl border border-[#f2d49b] bg-[#fff8e8] p-6 text-[#805b16]">
            <h1 className="text-xl font-extrabold">
              Your account is temporarily suspended.
            </h1>
            <p className="mt-3 text-sm leading-6">
              Your access to Help2Play has been suspended.
            </p>
            <p className="mt-3 text-sm leading-6">
              If you have any questions or concerns, please contact us at{" "}
              <a
                href="mailto:support@help2play.ca"
                className="font-bold underline"
              >
                support@help2play.ca
              </a>
              .
            </p>
          </div>
        ) : (
          <>
            <h1 className="mt-8 text-center text-3xl font-extrabold">
              <span className="block">Sign in</span>
              <span className="mt-1 block text-2xl font-semibold">
                to offer or request cleats
              </span>
            </h1>

            <p className="mt-3 text-center text-[#355174]">
              {codeSent
                ? `Enter the six-digit code we sent to ${email.trim()}.`
                : "Enter your email and we'll send you a secure six-digit sign-in code."}
            </p>
            {inactiveSession && (
              <p className="mt-5 rounded-lg border border-[#f2d49b] bg-[#fff8e8] px-4 py-3 text-sm text-[#805b16]">
                You were signed out due to 8 hours of inactivity. Please sign
                in again.
              </p>
            )}

            {!codeSent ? (
              <>
                <form
                onSubmit={handleEmailSubmit}
                className="mt-8 rounded-2xl border border-[#d6e4fb] bg-white p-6"
              >
                <label htmlFor="email" className="block text-sm font-bold">
                  Email address
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="mt-2 w-full rounded-lg border border-[#c7d5e8] px-3 py-3 outline-none focus:border-[#2864c5]"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="mt-4 w-full rounded-full bg-[#2864c5] px-4 py-3 font-bold text-white hover:bg-[#1f52a5] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {loading ? "Sending..." : "Email me a sign-in code"}
                </button>
                {message && (
                  <p role="status" className="mt-4 text-sm">
                    {message}
                  </p>
                )}
                </form>
                <p className="mt-4 text-center text-sm text-[#55708f]">
                  New to Help2Play? Your account is created the first time you sign in.
                </p>
              </>
            ) : (
              <>
                <form
                onSubmit={handleCodeSubmit}
                className="mt-8 rounded-2xl border border-[#d6e4fb] bg-white p-6"
              >
                <label htmlFor="token" className="block text-sm font-bold">
                  Six-digit sign-in code
                </label>
                <input
                  id="token"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                  autoComplete="one-time-code"
                  value={token}
                  onChange={(e) => setToken(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="123456"
                  className="mt-2 w-full rounded-lg border border-[#c7d5e8] px-3 py-3 text-center text-2xl tracking-[0.5em] outline-none focus:border-[#2864c5]"
                />
                <button
                  type="submit"
                  disabled={loading || token.length !== 6}
                  className="mt-4 w-full rounded-full bg-[#2864c5] px-4 py-3 font-bold text-white hover:bg-[#1f52a5] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {loading ? "Verifying..." : "Verify and sign in"}
                </button>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
                  <button
                    type="button"
                    onClick={changeEmail}
                    className="font-semibold text-[#2864c5] underline"
                  >
                    Change email
                  </button>
                  <button
                    type="button"
                    onClick={() => void requestCode(true)}
                    disabled={loading || resendSeconds > 0}
                    className="font-semibold text-[#2864c5] underline disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {resendSeconds > 0
                      ? `Resend in ${resendSeconds}s`
                      : "Resend code"}
                  </button>
                </div>
                {message && (
                  <p role="status" className="mt-4 text-sm">
                    {message}
                  </p>
                )}
                </form>
                <p className="mt-4 text-center text-xs leading-5 text-slate-600">
                  Your code expires in 15 minutes and can only be used once. If you don&apos;t see the email, check your spam or junk folder.
                </p>
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <>
      <SiteHeader />
      <Suspense
        fallback={
          <main className="min-h-screen bg-[#f4f8fc] px-6 py-12 text-[#142642]" />
        }
      >
        <LoginForm />
      </Suspense>
    </>
  );
}
