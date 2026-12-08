import { requireHelp2PlayAdmin } from "@/lib/admin/auth";
import { writeHelp2PlayAdminAuditLog } from "@/lib/admin/audit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { connection } from "next/server";

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 50;

const VALID_STATUSES = [
  "open",
  "reviewing",
  "resolved",
  "dismissed",
  "all",
] as const;

const VALID_ACTIONS = ["review", "resolve", "dismiss"] as const;

type ReportStatus = (typeof VALID_STATUSES)[number];
type ReportAction = (typeof VALID_ACTIONS)[number];

function jsonResponse(
  body: Record<string, unknown>,
  status = 200
): Response {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      Vary: "Cookie",
    },
  });
}

function parsePositiveInteger(
  value: string | null,
  fallback: number
): number {
  if (!value) return fallback;

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return fallback;
  }

  return parsed;
}

/**
 * Returns a filtered, paginated report queue to an explicitly
 * authorized AAL2 administrator.
 */
export async function GET(request: Request): Promise<Response> {
  await connection();

  const authorization = await requireHelp2PlayAdmin();

  if (!authorization.ok) {
    switch (authorization.reason) {
      case "unauthenticated":
        return jsonResponse({ error: "Authentication required." }, 401);
      case "not_admin":
        return jsonResponse({ error: "Administrator access required." }, 403);
      case "mfa_required":
        return jsonResponse(
          { error: "Additional authentication required." },
          403
        );
      case "verification_failed":
        return jsonResponse(
          { error: "Administrator authorization could not be verified." },
          503
        );
    }
  }

  const searchParams = new URL(request.url).searchParams;
  const requestedStatus = searchParams.get("status") ?? "open";

  if (!VALID_STATUSES.includes(requestedStatus as ReportStatus)) {
    return jsonResponse({ error: "Invalid report status filter." }, 400);
  }

  const status = requestedStatus as ReportStatus;
  const page = parsePositiveInteger(searchParams.get("page"), 1);
  const pageSize = Math.min(
    parsePositiveInteger(searchParams.get("pageSize"), DEFAULT_PAGE_SIZE),
    MAX_PAGE_SIZE
  );

  const from = (page - 1) * pageSize;

  if (!Number.isSafeInteger(from)) {
    return jsonResponse({ error: "Invalid pagination parameters." }, 400);
  }

  const to = from + pageSize - 1;

  const auditResult = await writeHelp2PlayAdminAuditLog({
    adminUserId: authorization.user.id,
    action: "reports.queue.read",
    targetType: "report_queue",
    details: { status, page, pageSize },
  });

  if (!auditResult.success) {
    return jsonResponse(
      { error: "Administrator activity could not be recorded." },
      503
    );
  }

  try {
    const adminClient = createSupabaseAdminClient();

    let query = adminClient
      .from("help2play_reports")
      .select(
        "id, reporter_id, target_type, target_id, listing_id, reason, note, status, created_at, reviewed_at, reviewed_by, resolution_note",
        { count: "exact" }
      );

    if (status === "resolved") {
      query = query.eq("status", "actioned");
    } else if (status !== "all") {
      query = query.eq("status", status);
    }

    const newestFirst = status === "resolved" || status === "all";
    const { data: reports, error, count } = await query
      .order("created_at", { ascending: !newestFirst })
      .order("id", { ascending: !newestFirst })
      .range(from, to);

    if (error) {
      console.error("Administrator report queue lookup failed:", error);
      return jsonResponse(
        { error: "Report queue could not be loaded." },
        500
      );
    }

    const total = count ?? 0;
    const reportIds = (reports ?? []).map((report) => report.id);
    const { data: decisions, error: decisionsError } = reportIds.length
      ? await adminClient
          .from("help2play_moderation_decisions")
          .select("report_id, content_action, account_action, rationale, restriction_expires_at, decided_at")
          .in("report_id", reportIds)
      : { data: [], error: null };

    if (decisionsError) {
      console.error("Administrator moderation decision lookup failed:", decisionsError);
      return jsonResponse({ error: "Moderation decisions could not be loaded." }, 500);
    }

    const decisionsByReportId = new Map(
      (decisions ?? []).map((decision) => [decision.report_id, decision])
    );

    // Add reported material to the administrator-only queue. This endpoint is
    // protected by explicit administrator and AAL2 verification above.
    const enrichedReports = await Promise.all((reports ?? []).map(async (report) => {
      const details: Record<string, unknown> = {};
      let listingId = report.listing_id;

      if (report.target_type === "photo") {
        const { data: photo } = await adminClient.from("listing_photos")
          .select("id, listing_id, storage_path").eq("id", report.target_id).maybeSingle();
        if (photo) {
          listingId = photo.listing_id;
          const { data: signed } = await adminClient.storage.from("cleat-photos")
            .createSignedUrl(photo.storage_path, 15 * 60);
          details.photo_url = signed?.signedUrl ?? null;
        }
      }

      if (listingId) {
        const { data: listing } = await adminClient.from("cleat_listings")
          .select("id, owner_id, brand, size, condition, notes, status, listing_photos(id, storage_path)")
          .eq("id", listingId).maybeSingle();
        if (listing) {
          const firstPhoto = Array.isArray(listing.listing_photos) ? listing.listing_photos[0] : null;
          if (firstPhoto?.storage_path && !details.photo_url) {
            const { data: signed } = await adminClient.storage.from("cleat-photos")
              .createSignedUrl(firstPhoto.storage_path, 15 * 60);
            details.photo_url = signed?.signedUrl ?? null;
          }
          details.listing = { id: listing.id, owner_id: listing.owner_id, brand: listing.brand, size: listing.size, condition: listing.condition, notes: listing.notes, status: listing.status };
        }
      }

      if (report.target_type === "message") {
        const { data: message } = await adminClient.from("cleat_messages")
          .select("id, sender_id, message, created_at, reservation_id, message_type, moderation_removed_at")
          .eq("id", report.target_id).maybeSingle();
        if (message) {
          let originalMessage = message.message;
          if (message.moderation_removed_at) {
            const { data: evidence } = await adminClient.from("help2play_moderation_message_evidence")
              .select("original_message, removed_by, removed_at, report_id")
              .eq("message_id", report.target_id).maybeSingle();
            if (evidence?.original_message) originalMessage = evidence.original_message;
            if (evidence) details.message_evidence = { removed_by: evidence.removed_by, removed_at: evidence.removed_at, report_id: evidence.report_id };
          }
          details.message = { ...message, message: originalMessage };
        }
      }
      if (report.target_type === "request") {
        const { data: requestRecord } = await adminClient.from("cleat_reservations")
          .select("id, requester_id, listing_id, status, created_at")
          .eq("id", report.target_id).maybeSingle();
        if (requestRecord) details.request = requestRecord;
      }
      if (report.target_type === "user") details.reported_user_id = report.target_id;

      return {
        ...report,
        listing_id: listingId,
        target_details: details,
        moderation_decision: decisionsByReportId.get(report.id) ?? null,
        status: report.status === "actioned" ? "resolved" : report.status,
      };
    }));

    return jsonResponse({
      reports: enrichedReports,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
      filters: { status },
    });
  } catch (error) {
    console.error("Administrator report queue failed:", error);
    return jsonResponse(
      { error: "Report queue could not be loaded." },
      500
    );
  }
}

/**
 * Performs an atomic, audited administrator report action.
 * The authenticated session is passed to PostgreSQL so the RPC
 * can independently verify auth.uid() and AAL2.
 */
export async function POST(request: Request): Promise<Response> {
  await connection();

  const authorization = await requireHelp2PlayAdmin();

  if (!authorization.ok) {
    switch (authorization.reason) {
      case "unauthenticated":
        return jsonResponse({ error: "Authentication required." }, 401);
      case "not_admin":
        return jsonResponse({ error: "Administrator access required." }, 403);
      case "mfa_required":
        return jsonResponse(
          { error: "Additional authentication required." },
          403
        );
      case "verification_failed":
        return jsonResponse(
          { error: "Administrator authorization could not be verified." },
          503
        );
    }
  }

  let body: {
    reportId?: unknown;
    action?: unknown;
    resolutionNote?: unknown;
  };

  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid request body." }, 400);
  }

  const reportId =
    typeof body.reportId === "string" ? body.reportId : "";

  const action = body.action;
  const resolutionNote =
    typeof body.resolutionNote === "string"
      ? body.resolutionNote
      : null;

  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      reportId
    )
  ) {
    return jsonResponse({ error: "Invalid report ID." }, 400);
  }

  if (
    typeof action !== "string" ||
    !VALID_ACTIONS.includes(action as ReportAction)
  ) {
    return jsonResponse({ error: "Invalid report action." }, 400);
  }

  if (body.resolutionNote !== undefined && body.resolutionNote !== null) {
    if (
      typeof body.resolutionNote !== "string" ||
      body.resolutionNote.length > 1000
    ) {
      return jsonResponse({ error: "Invalid resolution note." }, 400);
    }
  }

  if (action === "review" && resolutionNote?.trim()) {
    return jsonResponse(
      { error: "A resolution note is not accepted for review actions." },
      400
    );
  }

  try {
    const supabase = await createSupabaseServerClient();

    const { data, error } = await supabase.rpc(
      "admin_update_help2play_report",
      {
        p_report_id: reportId,
        p_action: action,
        p_resolution_note: resolutionNote,
      }
    );

    if (error) {
      console.error("Administrator report action failed:", error);

      const message = error.message ?? "";

      if (
        message.includes("cannot transition") ||
        message.includes("not found") ||
        message.includes("Invalid report action")
      ) {
        return jsonResponse(
          { error: "The report could not be updated in its current state." },
          409
        );
      }

      if (
        message.includes("Authentication required") ||
        message.includes("AAL2") ||
        message.includes("Administrator access required")
      ) {
        return jsonResponse(
          { error: "Administrator authorization failed." },
          403
        );
      }

      return jsonResponse(
        { error: "The report action could not be completed." },
        500
      );
    }

    const report = Array.isArray(data) ? data[0] : data;

    if (!report) {
      return jsonResponse(
        { error: "The report action returned no result." },
        500
      );
    }

    return jsonResponse({
      success: true,
      report: {
        ...report,
        status: report.status === "actioned" ? "resolved" : report.status,
      },
    });
  } catch (error) {
    console.error("Administrator report action failed:", error);

    return jsonResponse(
      { error: "The report action could not be completed." },
      500
    );
  }
}