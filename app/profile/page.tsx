"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import SignOutConfirmDialog from "@/components/SignOutConfirmDialog";

function normalizePhone(value: string): string {
  let digits = value.replace(/\D/g, "");

  // Treat a leading 1 as the country code only when there are 11 digits.
  if (digits.length === 11 && digits.startsWith("1")) {
    digits = digits.slice(1);
  }

  return digits;
}

function formatPhone(value: string): string {
  const rawDigits = value.replace(/\D/g, "").slice(0, 11);
  const digits =
    rawDigits.length === 11 && rawDigits.startsWith("1")
      ? rawDigits.slice(1)
      : rawDigits.slice(0, 10);

  if (digits.length <= 3) {
    return digits.length ? `(${digits}` : "";
  }

  if (digits.length <= 6) {
    return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
  }

  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

export default function ProfilePage() {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [originalEmail, setOriginalEmail] = useState("");
  const [hasExistingProfile, setHasExistingProfile] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [termsAgreement, setTermsAgreement] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [userId, setUserId] = useState<string | null>(null);
  const [next, setNext] = useState("/");

  useEffect(() => {
    let active = true;

    async function loadProfile() {
      const params = new URLSearchParams(window.location.search);
      const requestedNext = params.get("next") || "/";
      const destination = new URL(requestedNext, window.location.origin);

      const safeNext =
        destination.origin === window.location.origin
          ? `${destination.pathname}${destination.search}${destination.hash}`
          : "/";

      if (active) setNext(safeNext);

      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (!active) return;

      if (authError || !authData.user) {
        router.replace(
          `/login?next=${encodeURIComponent(
            `/profile?next=${encodeURIComponent(safeNext)}`
          )}`
        );
        return;
      }

      const user = authData.user;

      setUserId(user.id);
      setEmail(user.email ?? "");
      setOriginalEmail(user.email ?? "");

      const { data: profile, error: profileError } = await supabase
        .from("parent_contacts")
        .select("first_name, last_name, phone")
        .eq("user_id", user.id)
        .maybeSingle();

      if (!active) return;

      if (profileError) {
        setError("We couldn't load your profile. Please try again.");
        setLoading(false);
        return;
      }

      setHasExistingProfile(Boolean(profile));

      if (profile) {
        setFirstName(profile.first_name ?? "");
        setLastName(profile.last_name ?? "");
        setPhone(formatPhone(profile.phone ?? ""));
      }

      const { data: hasConsents, error: consentError } =
        await supabase.rpc("has_current_help2play_legal_consents");

      if (!active) return;

      if (consentError) {
        console.error("Consent status check failed:", consentError);
        setError("We couldn't verify your legal acknowledgements. Please try again.");
        setLoading(false);
        return;
      }

      if (hasConsents === true) {
        setPrivacyConsent(true);
        setTermsAgreement(true);
      }

      setLoading(false);
    }

    void loadProfile();

    return () => {
      active = false;
    };
  }, [router]);

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!userId || saving) return;

    const cleanFirstName = firstName.trim();
    const cleanLastName = lastName.trim();

    if (!cleanFirstName || cleanFirstName.length > 20) {
      setError("Please enter your first name (1–20 characters).");
      return;
    }

    if (!cleanLastName || cleanLastName.length > 30) {
      setError("Please enter your last name (1–30 characters).");
      return;
    }

    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError("Please enter a valid email address.");
      return;
    }

    const phoneDigits = normalizePhone(phone);

    if (phoneDigits.length !== 0 && phoneDigits.length !== 10) {
      setError("Please enter a valid 10-digit phone number.");
      return;
    }

    if (!privacyConsent || !termsAgreement) {
      setError(
        "Please read and accept the Privacy Policy and Terms of Use to continue."
      );
      return;
    }

    setSaving(true);
    setError("");
    setSuccess("");

    const emailChanged = cleanEmail.toLowerCase() !== originalEmail.trim().toLowerCase();

    const response = await fetch("/api/text-safety", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        operation: "profile",
        firstName: cleanFirstName,
        lastName: cleanLastName,
        phone: phoneDigits || null,
      }),
    });
    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      setSaving(false);
      setError(typeof result.error === "string" ? result.error : "We couldn't save your profile. Please try again.");
      return;
    }

    if (emailChanged) {
      const { error: emailChangeError } = await supabase.auth.updateUser({
        email: cleanEmail,
      });

      setSaving(false);

      if (emailChangeError) {
        setError(
          `Your profile was saved, but we couldn't start the email change: ${emailChangeError.message}`
        );
        return;
      }

      setOriginalEmail(cleanEmail);
      setSuccess(
        "Your email change is pending. Please confirm the change using the links sent to both your current and new email addresses. You can confirm them in either order. Your email address will be updated after both confirmations are completed."
      );
      return;
    }

    setSaving(false);
    router.replace(next);
    router.refresh();
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-[#f4f8fc] p-8 text-[#142642]">
        Loading your profile…
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#f4f8fc] px-5 py-10 text-[#142642] sm:px-8">
      <div className="mx-auto max-w-2xl">
        <div className="flex items-center justify-between gap-4">
          <Link href="/" className="font-bold text-[#2864c5]">
            ← Back to Help2Play
          </Link>

          <button
            type="button"
            onClick={() => setSignOutConfirmOpen(true)}
            className="rounded-full border border-blue-200 bg-white px-5 py-3 text-sm font-bold hover:bg-blue-50"
          >
            Sign out
          </button>
        </div>

        <SignOutConfirmDialog
          open={signOutConfirmOpen}
          onClose={() => setSignOutConfirmOpen(false)}
        />

        <div className="mt-8">
          <h1 className="text-3xl font-extrabold">
            Complete your profile
          </h1>

          <p className="mt-2 text-slate-600">
            A few details will help other parents in the Help2Play
            community connect with you.
          </p>

          <p className="mt-2 text-xs leading-relaxed text-slate-500">
            Your first and last name are shown to the other family when you send or receive a request. Your email and phone number are never shown.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
          >
            {error}
          </div>
        )}

        {success && (
          <div
            role="status"
            className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
          >
            {success}
          </div>
        )}

        <form
          onSubmit={handleSave}
          noValidate
          className="mt-8 space-y-5 rounded-2xl border border-blue-100 bg-white p-6"
        >
          <div>
            <label className="mb-2 block text-sm font-bold">
              Email address
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
              className="w-full rounded-lg border border-[#c7d5e8] px-3 py-3 outline-none focus:border-[#2864c5]"
            />
            {hasExistingProfile && (
              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm leading-relaxed text-amber-900">
                <p>
                  To change your email address, you must confirm <strong>both</strong> email accounts.
                </p>
                <p className="mt-2">
                  Please click the <strong>Confirm Email Change</strong> link in both emails sent to your current and new email addresses. You can confirm them in either order.
                </p>
                <p className="mt-2">
                  <strong>Your email address will be updated after both confirmations are completed.</strong>
                </p>
              </div>
            )}
          </div>

          <div>
            <label htmlFor="firstName" className="mb-2 block text-sm font-bold">
              First name <span className="text-red-600">*</span>
            </label>
            <input
              id="firstName"
              type="text"
              maxLength={20}
              autoComplete="given-name"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              className="w-full rounded-lg border border-[#c7d5e8] px-3 py-3 outline-none focus:border-[#2864c5]"
            />
            <p className={`mt-1 text-right text-xs ${firstName.length === 20 ? "text-red-600" : "text-slate-500"}`}>
              {firstName.length}/20
            </p>
          </div>

          <div>
            <label htmlFor="lastName" className="mb-2 block text-sm font-bold">
              Last name <span className="text-red-600">*</span>
            </label>
            <input
              id="lastName"
              type="text"
              maxLength={30}
              autoComplete="family-name"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              className="w-full rounded-lg border border-[#c7d5e8] px-3 py-3 outline-none focus:border-[#2864c5]"
            />
            <p className={`mt-1 text-right text-xs ${lastName.length === 30 ? "text-red-600" : "text-slate-500"}`}>
              {lastName.length}/30
            </p>
          </div>

          <div>
            <label htmlFor="phone" className="mb-2 block text-sm font-bold">
              Phone{" "}
              <span className="font-normal text-slate-500">
                (Recommended)
              </span>
            </label>
            <input
              id="phone"
              type="tel"
              inputMode="numeric"
              maxLength={18}
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(formatPhone(e.target.value))}
              placeholder="(416) 555-0123"
              className="w-full rounded-lg border border-[#c7d5e8] px-3 py-3 outline-none focus:border-[#2864c5]"
            />
            <p className="mt-1 text-right text-xs text-slate-500">
              {normalizePhone(phone).length}/10 digits
            </p>
          </div>

          <div className="space-y-4 border-t border-blue-100 pt-5">
            <h2 className="text-lg font-extrabold">
              Legal acknowledgements
            </h2>

            <label className="flex items-start gap-3 text-sm leading-relaxed">
              <input
                type="checkbox"
                checked={privacyConsent}
                onChange={(e) => setPrivacyConsent(e.target.checked)}
                className="mt-1 h-4 w-4 shrink-0 accent-[#2864c5]"
              />
              <span>
                I have read and consent to the privacy practices described
                in the{" "}
                <a
                  href="/privacy-policy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-[#2864c5] underline"
                >
                  Privacy Policy
                </a>
                .
              </span>
            </label>

            <label className="flex items-start gap-3 text-sm leading-relaxed">
              <input
                type="checkbox"
                checked={termsAgreement}
                onChange={(e) => setTermsAgreement(e.target.checked)}
                className="mt-1 h-4 w-4 shrink-0 accent-[#2864c5]"
              />
              <span>
                I am an adult and I agree to the{" "}
                <a
                  href="/terms-of-use"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-[#2864c5] underline"
                >
                  Terms of Use
                </a>
                .
              </span>
            </label>

            <p className="text-xs text-slate-500">
              Both acknowledgements are required to continue. Your
              acknowledgements are recorded with the applicable document
              versions and timestamps.
            </p>
          </div>

          <div className="border-t border-blue-100 pt-5">
            <button
              type="submit"
              disabled={saving || !privacyConsent || !termsAgreement}
              className="w-full rounded-full bg-[#2864c5] px-6 py-3 font-bold text-white hover:bg-[#1f52a5] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? "Saving…" : "Save and continue"}
            </button>

            <p className="mt-3 text-center text-xs text-slate-500">
              You can update your profile details at any time from your account.
            </p>
          </div>
        </form>
      </div>
    </main>
  );
}