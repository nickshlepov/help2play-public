import { connection } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
};

function json(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status, headers });
}

/**
 * Permanently deletes the signed-in member while retaining anonymized exchange
 * records. The authenticated user ID is always taken from the verified session.
 */
export async function POST() {
  await connection();

  try {
    const supabase = await createSupabaseServerClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();

    if (authError || !authData.user) {
      return json({ error: "Please sign in again before deleting your account." }, 401);
    }

    const user = authData.user;
    const admin = createSupabaseAdminClient();

    // Run all privileged data preparation atomically in the database. The RPC
    // independently enforces administrator, restriction, referral and exchange
    // protections before changing any records.
    const { error: preparationError } = await admin.rpc(
      "prepare_help2play_account_deletion",
      { p_user_id: user.id }
    );

    if (preparationError) {
      const message = preparationError.message ?? "";
      console.error("Account deletion preparation failed:", preparationError);

      if (message.includes("Administrator accounts") || message.includes("administrator history")) {
        return json({
          error: "Administrator accounts cannot be deleted through self-service. Please contact contact@help2play.ca.",
        }, 403);
      }

      if (message.includes("Restricted accounts")) {
        return json({
          error: "Your account is currently restricted. Please contact contact@help2play.ca.",
        }, 403);
      }

      if (message.includes("referral records")) {
        return json({
          error: "This account has existing referral records that must be preserved. Please contact contact@help2play.ca to arrange deletion.",
        }, 409);
      }

      if (message.includes("accepted exchange")) {
        return json({
          error: "You cannot delete your account while an accepted exchange is awaiting handover confirmation. Please complete or resolve the exchange first.",
        }, 409);
      }

      return json({
        error: "Your account data could not be safely prepared for deletion. Please try again or contact contact@help2play.ca.",
      }, 500);
    }

    // Auth deletion cascades the profile and personal sign-in identity, while
    // Migration 92 sets retained exchange participant references to NULL.
    const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);

    if (deleteError) {
      console.error("Account deletion failed at Auth removal:", deleteError);
      return json({
        error: "Your account data was prepared, but the sign-in account could not be deleted. Please contact contact@help2play.ca.",
      }, 500);
    }

    return json({ success: true });
  } catch (error) {
    console.error("Account deletion endpoint failed:", error);
    return json({
      error: "Your account could not be deleted. Please try again or contact contact@help2play.ca.",
    }, 500);
  }
}
