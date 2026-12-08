"use client";

import { useCallback, useEffect, useState } from "react";
import ModerationDecisionDialog from "@/components/admin/ModerationDecisionDialog";
import Link from "next/link";

type ReportStatus =
  | "open"
  | "reviewing"
  | "resolved"
  | "dismissed"
  | "all";

type ReportAction = "review" | "resolve" | "dismiss";

type Report = {
  id: string;
  reporter_id: string | null;
  target_type: string;
  target_id: string;
  listing_id: string | null;
  reason: string;
  note: string | null;
  status: Exclude<ReportStatus, "all">;
  created_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
  resolution_note: string | null;
  moderation_decision?: {
    content_action: string;
    account_action: string;
    rationale: string;
    restriction_expires_at: string | null;
    decided_at: string;
  } | null;
  target_details?: {
    listing?: { brand: string | null; size: string; condition: string; notes: string | null; owner_id: string; status: string };
    message?: { message: string; sender_id: string; created_at: string; message_type: string };
    request?: { requester_id: string; status: string; created_at: string };
    photo_url?: string | null;
    reported_user_id?: string;
  };
};

type QueueResponse = {
  reports: Report[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  filters: {
    status: ReportStatus;
  };
  error?: string;
};

type ActionResponse = {
  success?: boolean;
  report?: Report;
  error?: string;
};

const FILTERS: { value: ReportStatus; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "reviewing", label: "Reviewing" },
  { value: "resolved", label: "Resolved" },
  { value: "all", label: "All reports" },
];

function formatDate(value: string): string {
  return new Date(value).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function formatLabel(value: string): string {
  return value
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatAccountDecision(decision: NonNullable<Report["moderation_decision"]>): string {
  switch (decision.account_action) {
    case "warning":
      return "Warning issued";
    case "temporary_suspension":
      return decision.restriction_expires_at
        ? `Suspended until ${formatDate(decision.restriction_expires_at)}`
        : "Temporary suspension";
    case "permanent_ban":
      return "Permanent ban";
    default:
      return "No account action";
  }
}

function formatContentDecision(action: string): string {
  switch (action) {
    case "remove_listing":
      return "Listing removed";
    case "remove_message":
      return "Message removed";
    default:
      return "No content action";
  }
}

export default function ReportsQueueClient() {
  const [status, setStatus] = useState<ReportStatus>("open");
  const [page, setPage] = useState(1);

  const [reports, setReports] = useState<Report[]>([]);
  const [pagination, setPagination] = useState<
    QueueResponse["pagination"] | null
  >(null);
  const [openCount, setOpenCount] = useState(0);
  const [reviewingCount, setReviewingCount] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyReportId, setBusyReportId] = useState<string | null>(null);
  const [pendingDecision, setPendingDecision] = useState<{
    report: Report;
    action: "resolve" | "dismiss";
  } | null>(null);
  const [resolutionNote, setResolutionNote] = useState("");
  const [resolutionNoteError, setResolutionNoteError] = useState("");
  const [decisionReport, setDecisionReport] = useState<Report | null>(null);

  const loadReports = useCallback(
    async (signal: AbortSignal) => {
      try {
        const params = new URLSearchParams({
          status,
          page: String(page),
          pageSize: status === "resolved" || status === "all" ? "10" : "25",
        });

        const response = await fetch(
          `/api/admin/reports?${params.toString()}`,
          {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
            signal,
          }
        );

        const result = (await response.json()) as QueueResponse;

        if (!response.ok) {
          throw new Error(
            result.error ?? "The report queue could not be loaded."
          );
        }

        if (!signal.aborted) {
          setReports(result.reports);
          setPagination(result.pagination);
        }
      } catch (err) {
        if (signal.aborted) return;

        setReports([]);
        setPagination(null);
        setError(
          err instanceof Error
            ? err.message
            : "The report queue could not be loaded."
        );
      } finally {
        if (!signal.aborted) {
          setLoading(false);
        }
      }
    },
    [status, page]
  );

  useEffect(() => {
    const controller = new AbortController();

    queueMicrotask(() => {
      void loadReports(controller.signal);
    });

    return () => controller.abort();
  }, [loadReports]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadOutstandingCounts() {
      try {
        const [openResponse, reviewingResponse] = await Promise.all(
          (["open", "reviewing"] as const).map(async (queueStatus) => {
            const params = new URLSearchParams({
              status: queueStatus,
              page: "1",
              pageSize: "1",
            });
            const response = await fetch(
              `/api/admin/reports?${params.toString()}`,
              {
                method: "GET",
                credentials: "same-origin",
                cache: "no-store",
                signal: controller.signal,
              }
            );
            const result = (await response.json()) as QueueResponse;
            if (!response.ok) {
              throw new Error(result.error ?? "Queue counts could not be loaded.");
            }
            return result.pagination.total;
          })
        );

        if (!controller.signal.aborted) {
          setOpenCount(openResponse);
          setReviewingCount(reviewingResponse);
        }
      } catch {
        // Keep the queue usable if the optional filter counts cannot be loaded.
      }
    }

    void loadOutstandingCounts();
    return () => controller.abort();
  }, [reports]);

  function changeStatus(nextStatus: ReportStatus) {
    setLoading(true);
    setError(null);
    setActionError(null);
    setStatus(nextStatus);
    setPage(1);
  }

  async function performAction(report: Report, action: ReportAction) {
    if (busyReportId) return;

    if (action === "resolve" || action === "dismiss") {
      setPendingDecision({ report, action });
      setResolutionNote("");
      setResolutionNoteError("");
      return;
    }

    await submitAction(report, action, null);
  }

  async function submitAction(
    report: Report,
    action: ReportAction,
    note: string | null
  ) {
    if (busyReportId) return;

    setBusyReportId(report.id);
    setActionError(null);

    try {
      const response = await fetch("/api/admin/reports", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          reportId: report.id,
          action,
          resolutionNote: note,
        }),
      });

      const result = (await response.json()) as ActionResponse;

      if (!response.ok) {
        throw new Error(
          result.error ?? "The report action could not be completed."
        );
      }

      if (!result.success) {
        throw new Error("The report action was not confirmed.");
      }

      if (action === "review") {
        // Move the administrator directly to the queue containing this report.
        setPage(1);
        setStatus("reviewing");
      } else {
        const controller = new AbortController();
        await loadReports(controller.signal);
      }

      setPendingDecision(null);
      setResolutionNote("");
      setResolutionNoteError("");
    } catch (err) {
      if (action === "resolve" || action === "dismiss") {
        setActionError(
          err instanceof Error
            ? err.message
            : "The report action could not be completed."
        );
      } else {
        setActionError(
          err instanceof Error
            ? err.message
            : "The report action could not be completed."
        );
      }
    } finally {
      setBusyReportId(null);
    }
  }

  function confirmDecision() {
    if (!pendingDecision || busyReportId) return;

    const note = resolutionNote.trim();
    if (!note) {
      setResolutionNoteError("Please add a resolution note.");
      return;
    }

    if (note.length > 1000) {
      setResolutionNoteError("The resolution note cannot exceed 1,000 characters.");
      return;
    }

    void submitAction(pendingDecision.report, pendingDecision.action, note);
  }

  return (
    <main className="min-h-screen bg-[#f4f8fc] px-4 py-8 text-[#142642] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <header className="mb-8">
          <p className="text-sm font-semibold uppercase tracking-wide text-blue-700">
            Help2Play administration
          </p>

          <h1 className="mt-2 text-3xl font-bold">
            Report management
          </h1>

          <p className="mt-2 text-sm text-slate-600">
            Review and manage reports submitted by community members.
          </p>
          <nav aria-label="Admin navigation" className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
            <Link href="/admin" className="text-blue-700 underline">← Return to Main Admin Page</Link>
            <Link href="/" className="text-blue-700 underline">← Return to Help2Play</Link>
            <a href="/admin/restrictions" className="text-blue-700 underline">Account Restrictions</a>
          </nav>
        </header>

        <section className="rounded-2xl border border-[#d6e4fb] bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-lg font-bold">Report queue</h2>

            {pagination && (
              <p className="text-sm text-slate-500">
                {pagination.total}{" "}
                {pagination.total === 1 ? "report" : "reports"}
              </p>
            )}
          </div>

          <div
            className="mt-5 flex flex-wrap gap-2"
            aria-label="Filter reports by status"
          >
            {FILTERS.map((filter) => (
              <button
                key={filter.value}
                type="button"
                onClick={() => changeStatus(filter.value)}
                aria-pressed={status === filter.value}
                className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${
                  status === filter.value
                    ? "border-blue-700 bg-blue-700 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <span>{filter.label}</span>
                {filter.value === "open" && openCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="ml-2 inline-block h-2 w-2 rounded-full bg-red-600 align-middle"
                  />
                )}
                {filter.value === "reviewing" && reviewingCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="ml-2 inline-block h-2 w-2 rounded-full bg-red-600 align-middle"
                  />
                )}
              </button>
            ))}
          </div>

          {actionError && (
            <div
              role="alert"
              className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
            >
              {actionError}
              <button
                type="button"
                onClick={() => setActionError(null)}
                className="ml-2 font-semibold underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {loading && (
            <div className="py-12 text-center text-sm text-slate-500">
              Loading reports…
            </div>
          )}

          {!loading && error && (
            <div
              role="alert"
              className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
            >
              {error}

              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  setError(null);
                  const controller = new AbortController();
                  void loadReports(controller.signal);
                }}
                className="ml-2 font-semibold underline"
              >
                Try again
              </button>
            </div>
          )}

          {!loading && !error && reports.length === 0 && (
            <div className="py-12 text-center">
              <p className="font-semibold text-slate-700">
                No reports found.
              </p>
              <p className="mt-2 text-sm text-slate-500">
                There are currently no reports matching this filter.
              </p>
            </div>
          )}

          {!loading && !error && reports.length > 0 && (
            <div className="mt-6 space-y-4">
              {reports.map((report) => (
                <article
                  key={report.id}
                  className="rounded-xl border border-slate-200 p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-2 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800">
                        {(report.status === "open" ||
                          report.status === "reviewing") && (
                          <span
                            aria-hidden="true"
                            className="h-2 w-2 rounded-full bg-red-600"
                          />
                        )}
                        {formatLabel(report.status)}
                      </span>

                      {report.reason === "safety_concern" && (
                        <span className="inline-flex items-center rounded-full bg-red-100 px-3 py-1 text-xs font-bold text-red-800">
                          PRIORITY — SAFETY
                        </span>
                      )}
                      <span className="text-xs text-slate-500">
                        {formatLabel(report.target_type)}
                      </span>
                    </div>

                    <time
                      className="text-xs text-slate-500"
                      dateTime={report.created_at}
                    >
                      {formatDate(report.created_at)}
                    </time>
                  </div>

                  <div className="mt-4">
                    <h3 className="font-semibold text-slate-900">
                      {formatLabel(report.reason)}
                    </h3>

                    {report.note && (
                      <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">
                        {report.note}
                      </p>
                    )}
                  </div>

                  {report.target_details?.listing && (
                    <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <h4 className="text-sm font-bold text-slate-900">Reported listing</h4>
                      <p className="mt-1 text-sm text-slate-800">{report.target_details.listing.brand || "Soccer cleats"} · Size {report.target_details.listing.size}</p>
                      <p className="mt-1 text-xs text-slate-600">{formatLabel(report.target_details.listing.condition)} · Listing status: {report.target_details.listing.status}</p>
                      {report.target_details.listing.notes && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{report.target_details.listing.notes}</p>}
                      {report.target_details.photo_url && <img src={report.target_details.photo_url} alt="Reported listing evidence" className="mt-3 max-h-64 max-w-full rounded-lg border border-slate-200 object-contain" />}
                    </div>
                  )}
                  {report.target_details?.message && (
                    <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
                      <h4 className="text-sm font-bold text-slate-900">Reported message</h4>
                      <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800">{report.target_details.message.message}</p>
                      <p className="mt-2 text-xs text-slate-600">Sent {formatDate(report.target_details.message.created_at)} · Sender ID: {report.target_details.message.sender_id}</p>
                    </div>
                  )}
                  {report.target_details?.request && (
                    <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <h4 className="text-sm font-bold text-slate-900">Reported exchange</h4>
                      <p className="mt-1 text-sm text-slate-700">Status: {formatLabel(report.target_details.request.status)}</p>
                    </div>
                  )}
                  {report.status === "reviewing" && (
                    <div className="mt-4">
                      <button type="button" onClick={() => setDecisionReport(report)} className="rounded-full bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800">
                        Record moderation decision
                      </button>
                    </div>
                  )}

                  {report.status === "resolved" && report.moderation_decision && (
                    <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-4">
                      <p className="text-base font-extrabold text-blue-950">
                        ACCOUNT DECISION: {formatAccountDecision(report.moderation_decision)}
                      </p>
                      <p className="mt-1 text-sm font-bold text-slate-800">
                        CONTENT ACTION: {formatContentDecision(report.moderation_decision.content_action)}
                      </p>
                      <p className="mt-3 text-sm text-slate-700">
                        Rationale: {report.moderation_decision.rationale}
                      </p>
                    </div>
                  )}

                  <div className="mt-4 grid gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500 sm:grid-cols-2">
                    <p>
                      Report ID:{" "}
                      <span className="break-all font-mono">
                        {report.id}
                      </span>
                    </p>

                    <p>
                      Target ID:{" "}
                      <span className="break-all font-mono">
                        {report.target_id}
                      </span>
                    </p>

                    {report.reviewed_at && (
                      <p>
                        Reviewed: {formatDate(report.reviewed_at)}
                      </p>
                    )}

                    {report.resolution_note && (
                      <p className="sm:col-span-2">
                        Resolution note: {report.resolution_note}
                      </p>
                    )}
                  </div>

                  {(report.status === "open" ||
                    report.status === "reviewing") && (
                    <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                      {report.status === "open" && (
                        <button
                          type="button"
                          disabled={busyReportId !== null}
                          onClick={() =>
                            void performAction(report, "review")
                          }
                          className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50"
                        >
                          {busyReportId === report.id
                            ? "Processing…"
                            : "Start review"}
                        </button>
                      )}

                    </div>
                  )}

                  {busyReportId === report.id && (
                    <p className="mt-3 text-xs text-slate-500">
                      Saving administrator decision…
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}

          {!loading && !error && pagination && pagination.totalPages > 1 && (
            <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((current) => current - 1)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40"
              >
                Previous
              </button>

              <div className="flex items-center gap-1" aria-label="Report pages">
                {Array.from({ length: pagination.totalPages }, (_, index) => index + 1).map((pageNumber) => (
                  <button
                    key={pageNumber}
                    type="button"
                    aria-current={pageNumber === pagination.page ? "page" : undefined}
                    onClick={() => setPage(pageNumber)}
                    className={`h-9 min-w-9 rounded-lg px-2 text-sm font-semibold ${pageNumber === pagination.page ? "bg-blue-700 text-white" : "border border-slate-200 text-slate-700 hover:bg-slate-50"}`}
                  >
                    {pageNumber}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((current) => current + 1)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}
        </section>
      </div>

      {pendingDecision && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 px-4 py-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="resolution-dialog-title"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <h2 id="resolution-dialog-title" className="text-xl font-bold text-slate-900">
              {pendingDecision.action === "resolve" ? "Resolve report" : "Dismiss report"}
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Add a resolution note explaining this decision.
            </p>

            <label htmlFor="resolution-note" className="mt-5 block text-sm font-semibold text-slate-800">
              Resolution note (required)
            </label>
            <textarea
              id="resolution-note"
              value={resolutionNote}
              onChange={(event) => {
                setResolutionNote(event.target.value);
                if (resolutionNoteError) setResolutionNoteError("");
              }}
              maxLength={1000}
              rows={4}
              autoFocus
              className="mt-2 w-full rounded-lg border border-slate-300 p-3 text-sm"
              placeholder="Explain the decision..."
            />
            <p className="mt-1 text-right text-xs text-slate-500">
              {resolutionNote.length}/1,000
            </p>

            {resolutionNoteError && (
              <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
                {resolutionNoteError}
              </p>
            )}

            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={busyReportId !== null}
                onClick={() => {
                  setPendingDecision(null);
                  setResolutionNote("");
                  setResolutionNoteError("");
                }}
                className="rounded-full border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyReportId !== null}
                onClick={confirmDecision}
                className="rounded-full bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busyReportId ? "Saving…" : pendingDecision.action === "resolve" ? "Confirm resolve" : "Confirm dismiss"}
              </button>
            </div>
          </div>
        </div>
      )}
      {decisionReport && (
        <ModerationDecisionDialog
          reportId={decisionReport.id}
          targetType={decisionReport.target_type}
          onClose={() => setDecisionReport(null)}
          onSaved={() => {
            setDecisionReport(null);
            setLoading(true);
            const controller = new AbortController();
            void loadReports(controller.signal);
          }}
        />
      )}
    </main>
  );
}