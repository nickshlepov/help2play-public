"use client";

import { useState } from "react";

type Props = { reportId: string; targetType: string; onClose: () => void; onSaved: () => void };

function toLocalDateTimeInput(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export default function ModerationDecisionDialog({ reportId, targetType, onClose, onSaved }: Props) {
  const [contentAction, setContentAction] = useState("none");
  const [accountAction, setAccountAction] = useState("none");
  const [rationale, setRationale] = useState("");
  const [warningText, setWarningText] = useState("");
  const [startsAt, setStartsAt] = useState(toLocalDateTimeInput(new Date()));
  const [expiresAt, setExpiresAt] = useState("");
  const [operationalNotes, setOperationalNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/admin/moderation-decisions", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reportId, contentAction, accountAction, rationale, warningText, startsAt: accountAction === "temporary_suspension" ? new Date(startsAt).toISOString() : null, expiresAt: accountAction === "temporary_suspension" ? new Date(expiresAt).toISOString() : null, operationalNotes }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "The decision could not be recorded.");
      if (result.warning) setError(result.warning);
      else { onSaved(); }
      if (result.warning) onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : "The decision could not be recorded."); }
    finally { setBusy(false); }
  }

  return <div className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-black/50 px-4 py-6" role="dialog" aria-modal="true" aria-labelledby="moderation-decision-title">
    <div className="my-auto w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl">
      <h2 id="moderation-decision-title" className="text-xl font-bold text-slate-900">Record moderation decision</h2>
      <p className="mt-1 text-sm text-slate-600">One final decision is permitted for each report. Content and account actions are independent.</p>
      <label className="mt-5 block text-sm font-semibold text-slate-800">Content action</label>
      <select value={contentAction} onChange={e => setContentAction(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm">
        <option value="none">No content action</option>
        <option value="remove_listing" disabled={!(["listing", "photo"].includes(targetType))}>Remove listing</option>
        <option value="remove_message" disabled={targetType !== "message"}>Remove message</option>
      </select>
      <label className="mt-4 block text-sm font-semibold text-slate-800">Account action</label>
      <select value={accountAction} onChange={e => setAccountAction(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm">
        <option value="none">No account action</option><option value="warning">Warning</option><option value="temporary_suspension">Temporary suspension</option><option value="permanent_ban">Permanent ban</option>
      </select>
      {accountAction === "warning" && <><label className="mt-4 block text-sm font-semibold">Warning email explanation</label><textarea value={warningText} onChange={e => setWarningText(e.target.value)} maxLength={2000} rows={3} className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm" /></>}
      {accountAction === "temporary_suspension" && <div className="mt-4 grid gap-3 sm:grid-cols-2"><div><label className="block text-sm font-semibold">Starts</label><input type="datetime-local" value={startsAt} onChange={e => setStartsAt(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm" /></div><div><label className="block text-sm font-semibold">Expires</label><input type="datetime-local" value={expiresAt} onChange={e => setExpiresAt(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm" /></div></div>}
      <label className="mt-4 block text-sm font-semibold text-slate-800">Decision rationale (required)</label>
      <textarea value={rationale} onChange={e => setRationale(e.target.value)} maxLength={2000} rows={4} className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm" />
      {(accountAction === "temporary_suspension" || accountAction === "permanent_ban") && <><label className="mt-4 block text-sm font-semibold">Operational notes (optional)</label><textarea value={operationalNotes} onChange={e => setOperationalNotes(e.target.value)} maxLength={2000} rows={2} className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm" /><p className="mt-1 text-xs text-amber-800">Pending requests and accepted exchanges still require individual review. Expired suspensions do not automatically restore listings.</p></>}
      {error && <p role="alert" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{error}</p>}
      <div className="mt-6 flex flex-col-reverse justify-end gap-3 sm:flex-row"><button type="button" onClick={onClose} disabled={busy} className="rounded-full border border-slate-300 px-5 py-2.5 text-sm font-semibold">Cancel</button><button type="button" onClick={() => void submit()} disabled={busy || !rationale.trim() || (accountAction === "warning" && !warningText.trim()) || (accountAction === "temporary_suspension" && (!startsAt || !expiresAt || new Date(expiresAt) <= new Date(startsAt) || new Date(startsAt) > new Date()))} className="rounded-full bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : "Record decision"}</button></div>
    </div>
  </div>;
}
