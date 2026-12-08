import { requireHelp2PlayAdmin } from "@/lib/admin/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { connection } from "next/server";

export async function GET() {
  await connection();
  const authorization = await requireHelp2PlayAdmin();
  if (!authorization.ok) return Response.json({ error: "Administrator authorization required." }, { status: authorization.reason === "unauthenticated" ? 401 : 403, headers: { "Cache-Control": "private, no-store" } });

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from("help2play_moderation_decisions")
    .select("id, report_id, target_user_id, admin_user_id, account_action, rationale, decided_at, restriction_starts_at, restriction_expires_at, restriction_lifted_at, operational_status, email_status, auth_status")
    .in("account_action", ["warning", "temporary_suspension", "permanent_ban"])
    .order("decided_at", { ascending: false }).limit(200);
  if (error) {
    console.error("Account restrictions lookup failed:", error);
    return Response.json({ error: "Account restrictions could not be loaded." }, { status: 500 });
  }
  const rows = await Promise.all((data ?? []).map(async (item) => {
    const current = item.account_action === "permanent_ban"
      ? item.restriction_lifted_at ? "lifted" : "active"
      : item.account_action === "temporary_suspension"
        ? item.restriction_lifted_at ? "lifted" : item.restriction_expires_at && new Date(item.restriction_expires_at) <= new Date() ? "expired" : "active"
        : "history";
    const { data: userResult } = item.target_user_id ? await admin.auth.admin.getUserById(item.target_user_id) : { data: null };
    return { ...item, account_email: userResult?.user?.email ?? null, current_status: current };
  }));
  return Response.json({ restrictions: rows }, { headers: { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" } });
}
