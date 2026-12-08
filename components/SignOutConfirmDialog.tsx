"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

// One-time flag read by SiteHeader on the next page load to show the
// "signed out" message. Only this dialog sets it, so automatic sign-outs
// (inactivity, restriction, account deletion) never show the message.
export const SIGNED_OUT_FLAG = "help2play_signed_out";

type SignOutConfirmDialogProps = {
  open: boolean;
  onClose: () => void;
};

export default function SignOutConfirmDialog({
  open,
  onClose,
}: SignOutConfirmDialogProps) {
  const [signingOut, setSigningOut] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const stayButtonRef = useRef<HTMLButtonElement>(null);
  const signOutButtonRef = useRef<HTMLButtonElement>(null);
  const signingOutRef = useRef(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    stayButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        if (!signingOutRef.current) onCloseRef.current();
        return;
      }

      if (event.key === "Tab") {
        const first = stayButtonRef.current;
        const last = signOutButtonRef.current;
        if (!first || !last) return;

        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, [open]);

  if (!open) return null;

  function stay() {
    if (signingOutRef.current) return;
    setErrorMessage("");
    onClose();
  }

  async function confirmSignOut() {
    if (signingOutRef.current) return;
    signingOutRef.current = true;
    setSigningOut(true);
    setErrorMessage("");

    const { error } = await supabase.auth.signOut();

    if (error) {
      console.error("Could not sign out:", error);
      signingOutRef.current = false;
      setSigningOut(false);
      setErrorMessage("We couldn't sign you out. Please try again.");
      return;
    }

    try {
      window.sessionStorage.setItem(SIGNED_OUT_FLAG, "1");
    } catch {
      // Storage can be unavailable (private mode); sign-out still succeeded.
    }

    // Full page load so the header always remounts, reads the flag once and
    // clears it, and no signed-in data stays in memory.
    window.location.replace("/");
  }

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-[#071a45]/55 px-4 py-6"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) stay();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="sign-out-title"
        className="w-full max-w-sm rounded-2xl bg-white p-6 text-left shadow-2xl"
      >
        <h2 id="sign-out-title" className="text-xl font-extrabold text-[#071a45]">
          Do you want to sign out?
        </h2>

        {errorMessage && (
          <p role="alert" className="mt-3 text-sm font-semibold text-red-700">
            {errorMessage}
          </p>
        )}

        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            ref={stayButtonRef}
            type="button"
            disabled={signingOut}
            onClick={stay}
            className="rounded-full border border-slate-300 px-5 py-2.5 text-sm font-bold text-[#071a45] hover:bg-slate-50 disabled:opacity-50"
          >
            Stay on Help2Play
          </button>
          <button
            ref={signOutButtonRef}
            type="button"
            disabled={signingOut}
            onClick={() => void confirmSignOut()}
            className="rounded-full bg-[#071a45] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#18366d] disabled:opacity-50"
          >
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </section>
    </div>
  );
}
