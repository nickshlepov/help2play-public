"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";

type ConfirmationStatus = "pending" | "success" | "invalid";

export default function EmailChangeConfirmationPage() {
  const [status, setStatus] = useState<ConfirmationStatus>("invalid");
  const [loading, setLoading] = useState(true);
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    async function loadConfirmation() {
      const params = new URLSearchParams(window.location.search);
      const requestedStatus = params.get("status");

      if (
        requestedStatus === "pending" ||
        requestedStatus === "success" ||
        requestedStatus === "invalid"
      ) {
        setStatus(requestedStatus);
      }

      const { data } = await supabase.auth.getUser();

      setSignedIn(!!data.user);
      setLoading(false);
    }

    void loadConfirmation();
  }, []);

  const content = {
    pending: {
      title: "One confirmation completed",
      message:
        "Thank you. One email address has been confirmed. Please check your other inbox and click the confirmation link there to finish changing your email address.",
    },
    success: {
      title: "Email address successfully updated!",
      message:
        "Your Help2Play account email address has been successfully changed. You can now use your new email address to sign in.",
    },
    invalid: {
      title: "Confirmation unsuccessful",
      message:
        "This link is no longer valid. Apologies for the inconvenience. Please send an email to support@help2play.ca and we will help you.",
    },
  };

  const current = content[status];

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f4f8fc] px-5 text-[#142642]">
        <p>Verifying your confirmation…</p>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f4f8fc] px-5 py-10 text-[#142642]">
      <div className="w-full max-w-lg rounded-2xl border border-blue-100 bg-white p-8 text-center shadow-sm">
        <div
          className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full text-3xl font-bold ${
            status === "invalid"
              ? "bg-red-100 text-red-700"
              : status === "pending"
                ? "bg-amber-100 text-amber-700"
                : "bg-green-100 text-green-700"
          }`}
        >
          {status === "invalid" ? "!" : status === "pending" ? "…" : "✓"}
        </div>

        <h1 className="mt-6 text-2xl font-extrabold">
          {current.title}
        </h1>

        <p className="mt-4 text-sm leading-relaxed text-slate-600">
          {current.message}
        </p>

        {status === "pending" && (
          <p className="mt-4 text-sm font-medium text-amber-800">
            You can confirm the other email address in a different browser or
            on another device.
          </p>
        )}

        <div className="mt-8">
          {status === "success" && signedIn ? (
            <Link
              href="/account"
              className="inline-flex w-full justify-center rounded-full bg-[#2864c5] px-6 py-3 font-bold text-white hover:bg-[#1f52a5]"
            >
              Go to My Account
            </Link>
          ) : status === "success" ? (
            <Link
              href="/login"
              className="inline-flex w-full justify-center rounded-full bg-[#2864c5] px-6 py-3 font-bold text-white hover:bg-[#1f52a5]"
            >
              Sign in with your new email
            </Link>
          ) : status === "pending" && signedIn ? (
            <Link
              href="/account"
              className="inline-flex w-full justify-center rounded-full bg-[#2864c5] px-6 py-3 font-bold text-white hover:bg-[#1f52a5]"
            >
              Go to My Account
            </Link>
          ) : (
            <Link
              href="/"
              className="inline-flex w-full justify-center rounded-full bg-[#2864c5] px-6 py-3 font-bold text-white hover:bg-[#1f52a5]"
            >
              Back to Help2Play
            </Link>
          )}
        </div>
      </div>
    </main>
  );
}