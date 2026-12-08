import { requireHelp2PlayAdmin } from "@/lib/admin/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/notifications";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { connection } from "next/server";

function json(body: Record<string, unknown>, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" },
  });
}

export async function POST(request: Request) {
  await connection();
  const authorization = await requireHelp2PlayAdmin();
  if (!authorization.ok) {
    const status = authorization.reason === "unauthenticated" ? 401 : authorization.reason === "not_admin" || authorization.reason === "mfa_required" ? 403 : 503;
    return json({ error: "Administrator authorization required." }, status);
  }

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid request body." }, 400); }

  const reportId = typeof body.reportId === "string" ? body.reportId : "";
  const contentAction = body.contentAction;
  const accountAction = body.accountAction;
  const rationale = typeof body.rationale === "string" ? body.rationale.trim() : "";
  const warningText = typeof body.warningText === "string" ? body.warningText.trim() : null;
  const startsAt = typeof body.startsAt === "string" ? body.startsAt : null;
  const expiresAt = typeof body.expiresAt === "string" ? body.expiresAt : null;
  const operationalNotes = typeof body.operationalNotes === "string" ? body.operationalNotes.trim() : null;

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reportId)) return json({ error: "Invalid report ID." }, 400);
  if (!["none", "remove_listing", "remove_message"].includes(String(contentAction))) return json({ error: "Select a valid content action." }, 400);
  if (!["none", "warning", "temporary_suspension", "permanent_ban"].includes(String(accountAction))) return json({ error: "Select a valid account action." }, 400);
  if (!rationale || rationale.length > 2000) return json({ error: "A rationale (maximum 2,000 characters) is required." }, 400);
  if (accountAction === "warning" && (!warningText || warningText.length > 2000)) return json({ error: "Warning explanation is required (maximum 2,000 characters)." }, 400);
  if (accountAction === "temporary_suspension" && (!startsAt || !expiresAt || new Date(startsAt) > new Date() || new Date(expiresAt) <= new Date(startsAt) || new Date(expiresAt) <= new Date())) return json({ error: "Enter a suspension start no later than now and a future expiry." }, 400);

  const admin = createSupabaseAdminClient();
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("admin_record_help2play_moderation_decision", {
      p_report_id: reportId,
      p_content_action: contentAction,
      p_account_action: accountAction,
      p_rationale: rationale,
      p_warning_text: warningText,
      p_restriction_starts_at: startsAt,
      p_restriction_expires_at: expiresAt,
      p_operational_notes: operationalNotes,
    });
    if (error || !data) {
      console.error("Moderation decision database operation failed:", error);
      const message = error?.message ?? "";
      return json({ error: message.includes("already") || message.includes("closed") ? "This report already has a final outcome." : "The moderation decision could not be recorded." }, 409);
    }

    const decision = data as { id: string; target_user_id: string | null; account_action: string; restriction_starts_at: string | null; restriction_expires_at: string | null };
    if (decision.target_user_id && accountAction !== "none") {
      const { data: userResult, error: userError } = await admin.auth.admin.getUserById(decision.target_user_id);
      const targetEmail = userError ? null : userResult.user?.email ?? null;

      let authApplied = accountAction === "warning";
      if (accountAction === "temporary_suspension" || accountAction === "permanent_ban") {
        const durationHours = accountAction === "permanent_ban"
          ? 876000
          : Math.max(1, Math.ceil((new Date(expiresAt!).getTime() - new Date(startsAt!).getTime()) / 3600000));
        const { error: banError } = await admin.auth.admin.updateUserById(decision.target_user_id, { ban_duration: `${durationHours}h` });
        authApplied = !banError;
        if (banError) console.error("Supabase Auth restriction failed:", banError);

        // Permanently remove active listings and non-completed requests for a restricted account.
        // This marker is independent of the Auth ban and is never cleared when the restriction ends.
        const { error: removalError } = await admin.rpc("admin_remove_restricted_account_activity", {
          p_user_id: decision.target_user_id,
        });
        if (removalError) console.error("Permanent restricted-account activity removal failed:", removalError);

        const { data: hiddenListings, error: listingError } = await admin
          .from("cleat_listings")
          .update({ moderation_hidden_at: new Date().toISOString() })
          .eq("owner_id", decision.target_user_id)
          .in("status", ["available", "reserved"])
          .is("moderation_hidden_at", null)
          .select("id");
        if (listingError) console.error("Restriction listing hide failed:", listingError);
        const listingOutcome = listingError
          ? `Listing hiding failed: ${listingError.message}`
          : `${hiddenListings?.length ?? 0} active listing(s) hidden; review pending requests and accepted exchanges manually.`;
        const removalOutcome = removalError
          ? `Permanent activity removal failed: ${removalError.message}`
          : "Permanent removal markers applied to active listings and non-completed requests.";
        await admin.from("help2play_moderation_decisions").update({
          operational_status: banError || listingError || removalError ? "exception" : "in_progress",
          auth_status: banError ? "failed" : "applied",
          operational_notes: [operationalNotes, listingOutcome, removalOutcome].filter(Boolean).join("\n").slice(0, 2000),
        }).eq("id", decision.id);
      }

      const subject = accountAction === "warning" ? "Help2Play account warning" : accountAction === "temporary_suspension" ? "Help2Play temporary account suspension" : "Help2Play account permanently restricted";
      const bodyText = accountAction === "warning"
        ? `<p>${escapeHtml(warningText ?? "")}</p>`
        : `<p>${escapeHtml(rationale)}</p><p>${accountAction === "temporary_suspension" ? `Your account is suspended until ${new Date(expiresAt!).toLocaleString("en-CA")}.` : "Your account has been permanently restricted. You may appeal by contacting Help2Play through the contact page."}</p>`;
      let emailSent = false;
      if (targetEmail) {
        try {
          await sendEmail({ to: { email: targetEmail }, subject, htmlContent: `<p>Hello,</p>${bodyText}<p>If you have questions, please contact Help2Play through the website contact page.</p>`, textContent: `${accountAction === "warning" ? warningText : rationale}\n\n${accountAction === "temporary_suspension" ? `Your account is suspended until ${new Date(expiresAt!).toLocaleString("en-CA")}.` : accountAction === "permanent_ban" ? "Your account has been permanently restricted. You may appeal through the Help2Play contact page." : ""}` });
          emailSent = true;
        } catch (emailError) { console.error("Moderation notification email failed:", emailError); }
      } else {
        console.error("Moderation notification email could not be sent: target email unavailable.", userError);
      }
      await admin.from("help2play_moderation_decisions").update({
        email_status: emailSent ? "sent" : "failed",
        ...(accountAction === "warning" ? { operational_status: emailSent ? "completed" : "failed" } : !emailSent ? { operational_status: "exception" } : {}),
      }).eq("id", decision.id);
      return json({ success: true, decision, warning: !emailSent || !authApplied ? "Decision recorded. One or more external steps failed; review the operational status and complete them manually." : undefined });
    }

    await admin.from("help2play_moderation_decisions").update({ operational_status: "not_required", email_status: "not_required", auth_status: "not_required" }).eq("id", decision.id);
    return json({ success: true, decision });
  } catch (error) {
    console.error("Moderation decision request failed:", error);
    return json({ error: "The moderation decision could not be completed." }, 500);
  }
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);
}
