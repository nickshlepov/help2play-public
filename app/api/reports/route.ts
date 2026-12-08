import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { sendEmail } from "@/lib/notifications";

const TARGET_TYPES = ["listing", "photo", "user", "request", "message"] as const;
const REASONS = [
  "inappropriate_content",
  "sale_or_payment",
  "contact_details",
  "impersonation",
  "harassment",
  "safety_concern",
  "other",
] as const;

function response(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" },
  });
}

/**
 * Returns only the signed-in reporter's own report markers.
 * Report reasons, notes, report IDs, and moderation outcomes are never exposed.
 */
export async function GET() {
  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return response({ error: "Please sign in to view your report markers." }, 401);
    }

    const { createSupabaseAdminClient } = await import("@/lib/supabase/admin");
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from("help2play_reports")
      .select("target_type, target_id, listing_id")
      .eq("reporter_id", user.id);

    if (error) {
      console.error("Reporter report-marker lookup failed:", error);
      return response({ error: "Report status could not be loaded." }, 500);
    }

    return response({ reports: data ?? [] });
  } catch (error) {
    console.error("Reporter report-marker lookup failed:", error);
    return response({ error: "Report status could not be loaded." }, 500);
  }
}

export async function POST(request: Request) {
  let body: { targetType?: unknown; targetId?: unknown; reason?: unknown; note?: unknown };

  try {
    body = await request.json();
  } catch {
    return response({ error: "Invalid request body." }, 400);
  }

  if (typeof body.targetType !== "string" || !TARGET_TYPES.includes(body.targetType as (typeof TARGET_TYPES)[number])) {
    return response({ error: "Invalid report target." }, 400);
  }

  if (typeof body.targetId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.targetId)) {
    return response({ error: "Invalid report target ID." }, 400);
  }

  if (typeof body.reason !== "string" || !REASONS.includes(body.reason as (typeof REASONS)[number])) {
    return response({ error: "Select a valid report reason." }, 400);
  }

  if (body.note !== undefined && body.note !== null && (typeof body.note !== "string" || body.note.length > 1000)) {
    return response({ error: "The additional note must be 1,000 characters or fewer." }, 400);
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) return response({ error: "Please sign in to submit a report." }, 401);

    const { data: reportId, error } = await supabase.rpc("submit_help2play_report", {
      p_target_type: body.targetType,
      p_target_id: body.targetId,
      p_reason: body.reason,
      p_note: typeof body.note === "string" ? body.note.trim() || null : null,
    });

    if (error) {
      const message = error.message ?? "";
      if (message.includes("already reported")) return response({ error: "You have already reported this item." }, 409);
      if (message.includes("not found")) return response({ error: "This item is no longer available to report." }, 404);
      if (message.includes("cannot report") || message.includes("not a participant") || message.includes("connected to one of your exchanges")) {
        return response({ error: "You cannot report this item." }, 403);
      }
      if (message.includes("Authentication required")) return response({ error: "Please sign in to submit a report." }, 401);
      console.error("Help2Play report submission failed:", error);
      return response({ error: "Your report could not be submitted. Please try again." }, 500);
    }

    if (body.reason === "safety_concern") {
      // Alert administrators immediately without forwarding reporter identity,
      // report notes, or other potentially sensitive safeguarding details.
      // Recipients come from the server-only ADMIN_ALERT_EMAILS variable
      // (comma-separated). The public admin mailbox is the fallback.
      const adminRecipients = (process.env.ADMIN_ALERT_EMAILS ?? "")
        .split(",")
        .map((email) => email.trim())
        .filter(Boolean);
      if (adminRecipients.length === 0) adminRecipients.push("admin@help2play.ca");
      const alertResults = await Promise.allSettled(
        adminRecipients.map((email) =>
          sendEmail({
            to: { email },
            subject: "Help2Play urgent safety report",
            htmlContent:
              "<p>A new report marked <strong>Safety concern</strong> has been submitted.</p><p>Please sign in to the Help2Play administrator report queue and review it promptly. The report details are available only in the protected administrator area.</p><p>If a child may be in need of protection, follow the applicable Ontario reporting obligations. Do not wait for an internal investigation.</p>",
            textContent:
              "A new report marked Safety concern has been submitted. Please sign in to the Help2Play administrator report queue and review it promptly. Report details are available only in the protected administrator area. If a child may be in need of protection, follow applicable Ontario reporting obligations. Do not wait for an internal investigation.",
          })
        )
      );
      const failedAlerts = alertResults.filter((result) => result.status === "rejected");
      if (failedAlerts.length > 0) {
        console.error("Urgent safety report administrator alert delivery failed:", failedAlerts);
      }
    }

    return response({ success: true, reportId });
  } catch (error) {
    console.error("Help2Play report submission failed:", error);
    return response({ error: "Your report could not be submitted. Please try again." }, 500);
  }
}
