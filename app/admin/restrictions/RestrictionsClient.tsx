"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";

type Restriction = { id: string; report_id: string; target_user_id: string | null; account_email: string | null; account_action: string; rationale: string; decided_at: string; restriction_starts_at: string | null; restriction_expires_at: string | null; restriction_lifted_at: string | null; current_status: string; admin_user_id: string; operational_status: string; operational_notes: string | null; email_status: string; auth_status: string };
type Audit = { id: string; admin_user_id: string; action: string; target_id: string | null; details: Record<string, unknown>; created_at: string };
const filters = ["active", "expired", "lifted", "all"] as const;
const date = (value: string | null) => value ? new Date(value).toLocaleString("en-CA") : "—";

export default function RestrictionsClient() {
  const [items, setItems] = useState<Restriction[]>([]); const [audit, setAudit] = useState<Audit[]>([]);
  const [filter, setFilter] = useState<(typeof filters)[number]>("all"); const [error, setError] = useState(""); const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null); const [comments, setComments] = useState<Record<string, string>>({});
  const [expiry, setExpiry] = useState<Record<string, string>>({});
  const load = useCallback(async () => {
    const response = await fetch("/api/admin/restrictions", { credentials: "same-origin", cache: "no-store" });
    const value = await response.json(); if (!response.ok) throw new Error(value.error ?? "Could not load restrictions.");
    setItems(value.restrictions ?? []); setAudit(value.audit ?? []);
  }, []);
    useEffect(() => {
    let live = true;

    const timer = window.setTimeout(() => {
      load()
        .catch((e) => {
          if (live) {
            setError(e instanceof Error ? e.message : "Could not load restrictions.");
          }
        })
        .finally(() => {
          if (live) setLoading(false);
        });
    }, 0);

    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [load]);
  const visible = useMemo(() => items.filter(x => filter === "all" || x.current_status === filter), [items, filter]);
  async function act(item: Restriction, action: "change_expiry" | "lift_ban") {
    const comment = (comments[item.id] ?? "").trim();
    if (!comment) { setError("An administrator comment is mandatory for every restriction change."); return; }
    if (action === "change_expiry" && !expiry[item.id]) { setError("Choose the new expiry date and time."); return; }
    const prompt = action === "lift_ban" ? `Lift restriction for ${item.account_email ?? item.target_user_id}? Removed listings and requests will NOT be restored.` : "Save the revised suspension expiry?";
    if (!window.confirm(prompt)) return;
    setBusy(item.id); setError("");
    try {
      const response = await fetch("/api/restrictions", { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: item.id, action, comment, ...(action === "change_expiry" ? { expiresAt: new Date(expiry[item.id]).toISOString() } : {}) }) });
      const value = await response.json(); if (!response.ok) throw new Error(value.error ?? "Restriction update failed.");
      await load(); setComments(current => ({ ...current, [item.id]: "" }));
    } catch (e) { setError(e instanceof Error ? e.message : "Restriction update failed."); }
    finally { setBusy(null); }
  }
  return <main className="min-h-screen bg-[#f4f8fc] px-4 py-8 text-[#142642] sm:px-6"><div className="mx-auto max-w-6xl">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">Account Restrictions</h1><p className="mt-1 text-sm text-slate-600">Moderation decisions and restriction history. Warnings are shown as history, not active restrictions.</p><nav aria-label="Admin navigation" className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
  <Link href="/admin" className="text-blue-700 underline">← Return to Main Admin Page</Link>
  <Link href="/" className="text-blue-700 underline">← Return to Help2Play</Link>
</nav></div><a href="/admin/reports" className="text-sm font-semibold text-blue-700 underline">Back to reports</a></div>
    <div className="mt-6 flex flex-wrap gap-2">{filters.map(f => <button key={f} onClick={() => setFilter(f)} className={`rounded-full px-4 py-2 text-sm font-semibold ${filter === f ? "bg-blue-700 text-white" : "bg-white text-slate-700"}`}>{f === "all" ? "All records" : f[0].toUpperCase() + f.slice(1)}</button>)}</div>
    {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {loading ? <p className="mt-8 text-sm">Loading restrictions…</p> : visible.length === 0 ? <p className="mt-8 rounded-xl bg-white p-6 text-sm text-slate-600">No matching records.</p> : <div className="mt-6 space-y-4">{visible.map(x => <article key={x.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap justify-between gap-2"><div className="font-semibold">{x.account_email ?? x.target_user_id ?? "Unknown account"}</div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">{x.current_status.toUpperCase()}</span></div>
      <p className="mt-2 text-sm">{x.account_action.replaceAll("_", " ")} · Decided {date(x.decided_at)}</p><p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{x.rationale}</p>
      {x.restriction_starts_at && <p className="mt-2 text-sm text-slate-600">Started: {date(x.restriction_starts_at)}</p>}
      {x.restriction_expires_at && <p className="mt-1 text-sm font-semibold text-slate-700">{x.current_status === "expired" ? "Expired" : "Current expiry"}: {date(x.restriction_expires_at)}</p>}
      {x.restriction_lifted_at && <p className="mt-1 text-sm text-emerald-700">Lifted: {date(x.restriction_lifted_at)}</p>}
      <p className="mt-2 text-xs text-slate-500">Admin: {x.admin_user_id} · Auth: {x.auth_status} · Email: {x.email_status} · Operations: {x.operational_status}</p>
      {x.operational_notes && <p className="mt-1 whitespace-pre-wrap text-xs text-slate-500">Latest operations note: {x.operational_notes}</p>}
      <p className="mt-1 break-all text-xs text-slate-400">Report: {x.report_id}</p>
      {(x.account_action === "temporary_suspension" || x.account_action === "permanent_ban") && x.current_status === "active" && <div className="mt-4 border-t border-slate-100 pt-4">
        <label className="block text-xs font-semibold text-slate-700">Administrator comment (required for every change)</label><textarea value={comments[x.id] ?? ""} onChange={e => setComments(v => ({ ...v, [x.id]: e.target.value }))} maxLength={2000} rows={2} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm" placeholder="Record the reason for this administrative action." />
        {x.account_action === "temporary_suspension" && <div className="mt-3 flex flex-wrap items-end gap-2"><label className="text-xs font-semibold">Change expiry<input type="datetime-local" value={expiry[x.id] ?? (x.restriction_expires_at ? new Date(new Date(x.restriction_expires_at).getTime() - new Date(x.restriction_expires_at).getTimezoneOffset() * 60000).toISOString().slice(0,16) : "")} onChange={e => setExpiry(v => ({ ...v, [x.id]: e.target.value }))} className="mt-1 block rounded-lg border border-slate-300 p-2 text-sm" /></label><button disabled={busy === x.id} onClick={() => act(x, "change_expiry")} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy === x.id ? "Saving…" : "Save expiry"}</button></div>}
        <button disabled={busy === x.id} onClick={() => act(x, "lift_ban")} className="mt-3 rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 disabled:opacity-50">{busy === x.id ? "Processing…" : "Lift restriction"}</button>
      </div>}
    </article>)}</div>}
    <section className="mt-10"><h2 className="text-xl font-bold">Restriction audit history</h2><p className="mt-1 text-sm text-slate-600">Append-only administrator actions. Comments are retained with each event.</p>{audit.length === 0 ? <p className="mt-4 rounded-xl bg-white p-5 text-sm text-slate-600">No restriction-management audit events yet.</p> : <div className="mt-4 overflow-x-auto rounded-xl bg-white"><table className="w-full min-w-[680px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Date</th><th className="p-3">Action</th><th className="p-3">Administrator</th><th className="p-3">Comment / details</th></tr></thead><tbody>{audit.map(a => <tr key={a.id} className="border-t border-slate-100"><td className="p-3">{date(a.created_at)}</td><td className="p-3">{a.action}</td><td className="p-3">{a.admin_user_id}</td><td className="max-w-lg whitespace-pre-wrap p-3">{String(a.details?.administrator_comment ?? "")}</td></tr>)}</tbody></table></div>}</section>
  </div></main>;
}
