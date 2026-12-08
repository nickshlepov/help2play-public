"use client";

import { useState } from "react";

export type ReportTargetType = "listing" | "photo" | "user" | "request" | "message";

type Props = {
  targetType: ReportTargetType;
  targetId: string;
  onClose: () => void;
  onSubmitted?: () => void;
};

const REASONS = [
  ["inappropriate_content", "Inappropriate content"],
  ["sale_or_payment", "Sale or payment request"],
  ["contact_details", "Sharing contact details"],
  ["impersonation", "Impersonation"],
  ["harassment", "Harassment or abusive behaviour"],
  ["safety_concern", "Safety concern"],
  ["other", "Other"],
] as const;

export default function ReportDialog({ targetType, targetId, onClose, onSubmitted }: Props) {
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);

  async function submit() {
    if (!reason || submitting) return;
    setSubmitting(true);
    setError("");

    try {
      const response = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetType, targetId, reason, note: note.trim() || null }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(typeof result.error === "string" ? result.error : "Your report could not be submitted.");
        return;
      }
      onSubmitted?.();
      setSubmitted(true);
    } catch {
      setError("Your report could not be submitted. Please check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const targetLabel: Record<ReportTargetType, string> = {
    listing: "listing", photo: "photo", user: "person", request: "request or exchange", message: "message",
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 px-4 py-6" role="dialog" aria-modal="true" aria-labelledby="report-dialog-title">
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="report-dialog-title" className="text-xl font-bold text-slate-900">Report this {targetLabel[targetType]}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">Reports are confidential. The person being reported will not be told who submitted the report.</p>
          </div>
          <button type="button" onClick={onClose} disabled={submitting} aria-label="Close report dialog" className="rounded-full px-2 py-1 text-xl text-slate-500 hover:bg-slate-100">×</button>
        </div>

        {submitted ? (
          <div className="mt-6 rounded-xl border border-green-200 bg-green-50 p-4">
            <p role="status" className="inline-flex rounded-full border border-green-200 bg-green-100 px-3 py-1.5 text-sm font-bold text-green-800">
              Report submitted
            </p>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="rounded-full bg-green-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-green-800"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <>
        <div className="mt-5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm leading-5 text-amber-950">
          If a child or anyone else is in immediate danger, call 911. Help2Play reports are not monitored continuously.
        </div>

        <label htmlFor="report-reason" className="mt-5 block text-sm font-semibold text-slate-800">What is the concern?</label>
        <select id="report-reason" value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 bg-white p-3 text-sm">
          <option value="">Choose a reason</option>
          {REASONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>

        <label htmlFor="report-note" className="mt-4 block text-sm font-semibold text-slate-800">Additional information (optional)</label>
        <textarea id="report-note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={1000} rows={4} placeholder="Tell us anything that may help us review the report." className="mt-2 w-full rounded-lg border border-slate-300 p-3 text-sm" />
        <p className="mt-1 text-right text-xs text-slate-500">{note.length}/1,000</p>

        {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} disabled={submitting} className="rounded-full border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700">Cancel</button>
          <button type="button" onClick={() => void submit()} disabled={!reason || submitting} className="rounded-full bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">{submitting ? "Submitting…" : "Submit report"}</button>
        </div>
          </>
        )}
      </div>
    </div>
  );
}
