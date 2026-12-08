import { requireHelp2PlayAdmin } from "@/lib/admin/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { writeHelp2PlayAdminAuditLog } from "@/lib/admin/audit";
import { connection } from "next/server";

const headers = { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" };
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers });

export async function GET() {
  await connection();
  const authorization = await requireHelp2PlayAdmin();
  if (!authorization.ok) return json({ error: "Administrator authorization required." }, authorization.reason === "unauthenticated" ? 401 : 403);
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from("help2play_moderation_decisions")
    .select("id, report_id, target_user_id, admin_user_id, account_action, rationale, decided_at, restriction_starts_at, restriction_expires_at, restriction_lifted_at, operational_status, operational_notes, email_status, auth_status")
    .in("account_action", ["warning", "temporary_suspension", "permanent_ban"])
    .order("decided_at", { ascending: false }).limit(200);
  if (error) { console.error("Account restrictions lookup failed:", error); return json({ error: "Account restrictions could not be loaded." }, 500); }
  const rows = await Promise.all((data ?? []).map(async (item) => {
    const now = Date.now();
    const current = item.account_action === "warning" ? "history" : item.restriction_lifted_at ? "lifted" : item.account_action === "temporary_suspension" && item.restriction_expires_at && new Date(item.restriction_expires_at).getTime() <= now ? "expired" : "active";
    const { data: userResult } = item.target_user_id ? await admin.auth.admin.getUserById(item.target_user_id) : { data: null };
    return { ...item, account_email: userResult?.user?.email ?? null, current_status: current };
  }));
  const { data: audit, error: auditError } = await admin.from("help2play_admin_audit_log")
    .select("id, admin_user_id, action, target_type, target_id, details, created_at")
    .eq("target_type", "restriction").order("created_at", { ascending: false }).limit(300);
  if (auditError) console.error("Restriction audit history lookup failed:", auditError);
  return json({ restrictions: rows, audit: audit ?? [] });
}

export async function PATCH(request: Request) {
  await connection();
  const authorization = await requireHelp2PlayAdmin();
  if (!authorization.ok) return json({ error: "Administrator authorization required." }, authorization.reason === "unauthenticated" ? 401 : 403);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid request body." }, 400); }
  const id = typeof body.id === "string" ? body.id : "";
  const action = body.action;
  const comment = typeof body.comment === "string" ? body.comment.trim() : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return json({ error: "Invalid restriction ID." }, 400);
  if (action !== "change_expiry" && action !== "lift_ban") return json({ error: "Unsupported restriction action." }, 400);
  if (!comment || comment.length > 2000) return json({ error: "An administrator comment is required (maximum 2,000 characters)." }, 400);
  const admin = createSupabaseAdminClient();
  const { data: decision, error: lookupError } = await admin.from("help2play_moderation_decisions")
    .select("id, target_user_id, account_action, restriction_expires_at, restriction_lifted_at")
    .eq("id", id).maybeSingle();
  if (lookupError || !decision || !decision.target_user_id) return json({ error: "Restriction record could not be found." }, 404);
  if (decision.restriction_lifted_at) return json({ error: "This restriction has already been lifted." }, 409);

  if (action === "change_expiry") {
    if (decision.account_action !== "temporary_suspension") return json({ error: "Only temporary suspensions have an adjustable expiry." }, 400);
    const expiry = typeof body.expiresAt === "string" ? new Date(body.expiresAt) : new Date(NaN);
    if (!Number.isFinite(expiry.getTime()) || expiry.getTime() <= Date.now()) return json({ error: "Choose a future expiry date and time." }, 400);
    const durationSeconds = Math.max(1, Math.ceil((expiry.getTime() - Date.now()) / 1000));
    const { error: authError } = await admin.auth.admin.updateUserById(decision.target_user_id, { ban_duration: `${durationSeconds}s` });
    if (authError) { console.error("Restriction expiry update failed:", authError); return json({ error: "Supabase Auth could not update the restriction expiry." }, 502); }
    const { error: dbError } = await admin.from("help2play_moderation_decisions").update({ restriction_expires_at: expiry.toISOString(), operational_status: "completed", auth_status: "applied", operational_notes: comment }).eq("id", id);
    if (dbError) { console.error("Restriction record expiry update failed:", dbError); return json({ error: "Auth expiry changed, but the restriction record did not update. Administrator reconciliation is required." }, 500); }
    const audit = await writeHelp2PlayAdminAuditLog({ adminUserId: authorization.user.id, action: "restriction.expiry_changed", targetType: "restriction", targetId: id, details: { target_user_id: decision.target_user_id, previous_expiry: decision.restriction_expires_at, new_expiry: expiry.toISOString(), administrator_comment: comment } });
    if (!audit.success) return json({ error: "Expiry changed, but the audit write failed. Treat this as an operational exception and reconcile the audit record." }, 500);
    return json({ success: true, expiresAt: expiry.toISOString() });
  }

  if (decision.account_action !== "temporary_suspension" && decision.account_action !== "permanent_ban") return json({ error: "This record is not an active ban." }, 400);
  const { error: authError } = await admin.auth.admin.updateUserById(decision.target_user_id, { ban_duration: "none" });
  if (authError) { console.error("Restriction lift failed:", authError); return json({ error: "Supabase Auth could not lift the restriction." }, 502); }
  const liftedAt = new Date().toISOString();
  const { error: dbError } = await admin.from("help2play_moderation_decisions").update({ restriction_lifted_at: liftedAt, auth_status: "lifted", operational_status: "completed", operational_notes: comment }).eq("id", id);
  if (dbError) { console.error("Restriction lift record update failed:", dbError); return json({ error: "Auth restriction was lifted, but the history record did not update. Administrator reconciliation is required." }, 500); }
  const audit = await writeHelp2PlayAdminAuditLog({ adminUserId: authorization.user.id, action: "restriction.lifted", targetType: "restriction", targetId: id, details: { target_user_id: decision.target_user_id, account_action: decision.account_action, administrator_comment: comment } });
  if (!audit.success) return json({ error: "Restriction lifted, but the audit write failed. Reconcile the audit record." }, 500);
  return json({ success: true, liftedAt });
}
