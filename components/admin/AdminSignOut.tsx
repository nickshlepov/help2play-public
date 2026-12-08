"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";

export default function AdminSignOut() {
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  async function handleSignOut() {
    if (busy) return;

    setBusy(true);
    setErrorMessage("");

    const { data: sessionData } = await supabase.auth.getSession();
    const userId = sessionData.session?.user.id;

    const { error } = await supabase.auth.signOut({ scope: "local" });

    if (error) {
      console.error("Administrator sign-out failed:", error);
      setErrorMessage("Sign out failed. Please try again.");
      setBusy(false);
      return;
    }

    if (userId) {
      localStorage.removeItem(`help2play:last-activity:${userId}`);
    }

    // A full navigation ensures the next request is made without the
    // authenticated Supabase browser session or any previously rendered page.
    window.location.replace("/login");
  }

  return (
    <div className="fixed right-4 top-4 z-[60] flex max-w-[calc(100vw-2rem)] flex-col items-end gap-1">
      <button
        type="button"
        onClick={handleSignOut}
        disabled={busy}
        className="rounded-full border border-pink-300 bg-pink-100 px-4 py-2 text-sm font-bold text-pink-900 shadow-sm transition hover:bg-pink-200 disabled:cursor-wait disabled:opacity-60"
      >
        {busy ? "Signing out…" : "Sign Out"}
      </button>
      {errorMessage && (
        <p
          role="alert"
          className="rounded-md border border-red-200 bg-white px-3 py-2 text-right text-xs font-semibold text-red-700 shadow-sm"
        >
          {errorMessage}
        </p>
      )}
    </div>
  );
}
