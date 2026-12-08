import "server-only";

import type { User } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type AdminAuthorizationResult =
  | { ok: true; user: User }
  | {
      ok: false;
      reason: "unauthenticated" | "not_admin" | "mfa_required" | "verification_failed";
    };

/**
 * Verifies the current session, explicit administrator assignment and AAL2.
 * This check must run inside every privileged server operation; hiding an
 * admin page or button is not an authorization boundary.
 */
export async function requireHelp2PlayAdmin(): Promise<AdminAuthorizationResult> {
  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { ok: false, reason: "unauthenticated" };
    }

    const { data: assurance, error: assuranceError } =
      await supabase.auth.mfa.getAuthenticatorAssuranceLevel();

    if (assuranceError) {
      console.error("Admin MFA assurance check failed:", assuranceError);
      return { ok: false, reason: "verification_failed" };
    }

    if (assurance.currentLevel !== "aal2") {
      return { ok: false, reason: "mfa_required" };
    }

    const adminClient = createSupabaseAdminClient();
    const { data: assignment, error: assignmentError } = await adminClient
      .from("help2play_admin_users")
      .select("user_id")
      .eq("user_id", user.id)
      .maybeSingle();

    if (assignmentError) {
      console.error("Admin assignment lookup failed:", assignmentError);
      return { ok: false, reason: "verification_failed" };
    }

    if (!assignment) {
      return { ok: false, reason: "not_admin" };
    }

    return { ok: true, user };
  } catch (error) {
    console.error("Admin authorization check failed:", error);
    return { ok: false, reason: "verification_failed" };
  }
}
