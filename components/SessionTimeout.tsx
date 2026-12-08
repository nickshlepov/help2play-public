"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

const INACTIVITY_LIMIT = 8 * 60 * 60 * 1000;
const CHECK_INTERVAL = 30 * 1000;
const RESTRICTION_CHECK_INTERVAL = 15 * 1000;
const ACTIVITY_THROTTLE = 15 * 1000;

export default function SessionTimeout() {
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function initialise() {
      const { data } = await supabase.auth.getSession();
      if (active) setUserId(data.session?.user.id ?? null);
    }

    void initialise();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      const id = session?.user.id ?? null;
      if (event === "SIGNED_IN" && id) {
        localStorage.setItem(`help2play:last-activity:${id}`, String(Date.now()));
      }
      if (event === "SIGNED_OUT") {
        setUserId(null);
        return;
      }
      setUserId(id);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!userId) return;

    const storageKey = `help2play:last-activity:${userId}`;
    if (!localStorage.getItem(storageKey)) {
      localStorage.setItem(storageKey, String(Date.now()));
    }

    let lastWrite = 0;
    let signingOut = false;

    function recordActivity() {
      const now = Date.now();
      if (now - lastWrite < ACTIVITY_THROTTLE) return;
      lastWrite = now;
      localStorage.setItem(storageKey, String(now));
    }

    async function signOutForRestriction() {
      if (signingOut) return;
      signingOut = true;
      await supabase.auth.signOut();
      localStorage.removeItem(storageKey);
      window.location.replace("/login?error_code=user_banned");
    }

    async function checkRestriction() {
      if (signingOut) return;
      try {
        const response = await fetch("/api/account/restriction-status", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        });
        if (response.status === 401) return;
        if (!response.ok) {
          // The database RLS guard remains the security boundary if this UX
          // polling request is temporarily unavailable.
          console.error("Could not verify current account restriction status.");
          return;
        }
        const result = (await response.json()) as { restricted?: boolean };
        if (result.restricted) await signOutForRestriction();
      } catch (error) {
        console.error("Account restriction polling failed:", error);
      }
    }

    async function checkInactivity() {
      if (signingOut) return;
      const lastActivity = Number(localStorage.getItem(storageKey)) || Date.now();
      if (Date.now() - lastActivity >= INACTIVITY_LIMIT) {
        signingOut = true;
        await supabase.auth.signOut();
        localStorage.removeItem(storageKey);
        window.location.replace("/login?reason=inactive");
      }
    }

    function handleStorage(event: StorageEvent) {
      if (event.key === storageKey) void checkInactivity();
    }

    const activityEvents = ["pointerdown", "pointermove", "keydown", "scroll", "touchstart"];
    activityEvents.forEach((event) => window.addEventListener(event, recordActivity, { passive: true }));
    window.addEventListener("storage", handleStorage);
    window.addEventListener("focus", () => {
      void checkInactivity();
      void checkRestriction();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        void checkInactivity();
        void checkRestriction();
      }
    });

    const inactivityTimer = window.setInterval(() => void checkInactivity(), CHECK_INTERVAL);
    const restrictionTimer = window.setInterval(() => void checkRestriction(), RESTRICTION_CHECK_INTERVAL);
    void checkInactivity();
    void checkRestriction();

    return () => {
      activityEvents.forEach((event) => window.removeEventListener(event, recordActivity));
      window.removeEventListener("storage", handleStorage);
      window.clearInterval(inactivityTimer);
      window.clearInterval(restrictionTimer);
    };
  }, [userId]);

  return null;
}
