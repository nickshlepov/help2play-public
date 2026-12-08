"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import SiteHeader from "@/components/SiteHeader";
import { supabase } from "@/lib/supabase";
import ReportDialog, { type ReportTargetType } from "@/components/account/ReportDialog";

type HandoverMethod =
  | "weekday_practice"
  | "weekend_practice"
  | "public_place";

type Listing = {
  id: string;
  owner_id?: string;
  status: "available" | "reserved" | "completed";
  brand: string | null;
  size: string;
  condition: "New" | "Like new" | "Used — good condition";
  notes: string | null;
  handover_methods: HandoverMethod[];
  listing_photos: {
    id: string;
    storage_path: string;
  }[];
};

export default function ListingDetailsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [id, setId] = useState("");
  const [listing, setListing] = useState<Listing | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  // Request workflow state
  const [userId, setUserId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [showMessageRequired, setShowMessageRequired] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [requestStatus, setRequestStatus] = useState("");
  const [showSafetyNotice, setShowSafetyNotice] = useState(false);
  const [reportTarget, setReportTarget] = useState<{ type: ReportTargetType; id: string } | null>(null);
  const [reportedListingFor, setReportedListingFor] = useState<{ userId: string; listingId: string } | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      setUserId(data.user?.id ?? null);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? null);
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    let cancelled = false;

    params.then(({ id: listingId }) => {
      if (!cancelled) setId(listingId);
    });

    return () => {
      cancelled = true;
    };
  }, [params]);

  useEffect(() => {
    if (!listing || listing.status === "available") return;
    let robots = document.querySelector('meta[name="robots"]');
    if (!robots) {
      robots = document.createElement("meta");
      robots.setAttribute("name", "robots");
      document.head.appendChild(robots);
    }
    robots.setAttribute("content", "noindex, nofollow");
    return () => {
      robots?.remove();
    };
  }, [listing]);

  useEffect(() => {
    if (!id || typeof userId !== "string" || userId.length === 0) return;

    const currentUserId: string = userId;
    let cancelled = false;
    async function loadReportedListing() {
      try {
        const response = await fetch("/api/reports", { cache: "no-store" });
        if (!response.ok) return;
        const result = await response.json();
        const reported = (result.reports ?? []).some(
          (report: { target_type: string; target_id: string; listing_id: string | null }) =>
            (report.target_type === "listing" && report.target_id === id) ||
            ((report.target_type === "photo" || report.target_type === "listing") && report.listing_id === id)
        );
        if (!cancelled) setReportedListingFor(reported ? { userId: currentUserId, listingId: id } : null);
      } catch (error) {
        console.error("Reported-listing status could not be loaded:", error);
      }
    }

    void loadReportedListing();
    return () => { cancelled = true; };
  }, [id, userId]);

  useEffect(() => {
    if (!id) return;

    async function loadListing() {
      const { data } = await supabase
        .from("cleat_listings")
        .select(`
          id,
          owner_id,
          status,
          brand,
          size,
          condition,
          notes,
          handover_methods,
          listing_photos (
            id,
            storage_path
          )
        `)
        .eq("id", id)
        .eq("status", "available")
        .maybeSingle();

      let item: Listing | null = data ? (data as unknown as Listing) : null;

      if (!item) {
        const response = await fetch(`/api/listings/${encodeURIComponent(id)}/snapshot`, { cache: "no-store" });
        if (response.ok) {
          const snapshot = await response.json();
          item = snapshot.listing as Listing;
          if (snapshot.photoUrl) setPhotoUrl(snapshot.photoUrl as string);
        }
      }

      if (!item) {
        setNotFound(true);
        setLoading(false);
        return;
      }

      setListing(item);

      const photoPath = item.listing_photos?.[0]?.storage_path;
      if (photoPath && item.status === "available") {
        const { data: photoData } = await supabase.storage
          .from("cleat-photos")
          .createSignedUrl(photoPath, 3600);
        if (photoData?.signedUrl) setPhotoUrl(photoData.signedUrl);
      }

      setLoading(false);
    }

    loadListing();
  }, [id]);

  async function handleRequest() {
    setRequestStatus("");

    if (!userId) {
      window.location.href =
        `/login?next=${encodeURIComponent(`/listings/${id}`)}`;
      return;
    }

    if (userId === listing?.owner_id) {
      setRequestStatus("You cannot request your own listing.");
      return;
    }

    if (!message.trim()) {
      setShowMessageRequired(true);
      return;
    }

    setShowMessageRequired(false);

    setShowSafetyNotice(true);
  }

  async function confirmSafetyNotice() {
    setRequesting(true);
    setRequestStatus("");

    let response: Response;
    let result: { error?: unknown; reservationId?: unknown };

    try {
      response = await fetch("/api/text-safety", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "request", listingId: id, message: message.trim() }),
      });
      result = await response.json().catch(() => ({}));
    } catch {
      setRequesting(false);
      setShowSafetyNotice(false);
      setRequestStatus("We couldn't connect to Help2Play. Please check your connection and try again.");
      return;
    }

    const reservationId = typeof result.reservationId === "string" ? result.reservationId : null;

    setRequesting(false);
    setShowSafetyNotice(false);

    if (!response.ok) {
      const errorMessage = typeof result.error === "string" ? result.error.toLowerCase() : "";

      if (
        errorMessage.includes("duplicate key") ||
        errorMessage.includes("unique constraint") ||
        errorMessage.includes("already requested") ||
        errorMessage.includes("already exists")
      ) {
        setRequestStatus(
          "You've already requested these cleats. You can check your request status in My Account."
        );
      } else if (errorMessage.includes("request limit")) {
        setRequestStatus(
          "You've reached the request limit for these cleats. Please try again later."
        );
      } else if (errorMessage.includes("complete your help2play profile")) {
        setRequestStatus(
          "Please complete your profile in My Account before sending a request."
        );
      } else if (errorMessage.includes("isn't appropriate for our community")) {
        setRequestStatus("Your message contains language that isn't appropriate for our community. Please revise it and try again.");
      } else if (errorMessage.includes("payment details or personal contact information") || errorMessage.includes("payment or contact details")) {
        setRequestStatus("For everyone's safety, requests can't include payment details or personal contact information. You can exchange contact information after a request is accepted.");
      } else {
        setRequestStatus("We couldn't send your request. Please try again.");
      }

      return;
    }

    if (reservationId) {
      try {
        const response = await fetch("/api/notifications", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ reservationId }),
        });

        if (!response.ok) {
          console.error("Owner notification request failed.");
        }
      } catch (notificationError) {
        console.error("Owner notification failed:", notificationError);
      }
    }

    setRequestStatus("The giver will be notified.");
    setMessage("");
  }

  if (loading) {
    return (
      <>
        <SiteHeader />
        <main className="p-8">Loading cleats...</main>
      </>
    );
  }

  if (notFound || !listing) {
    return (
      <>
        <SiteHeader />
        <main className="mx-auto max-w-3xl px-6 py-16">
        <h1 className="text-2xl font-bold">Cleats not found</h1>
        <p className="mt-3">This listing may no longer be available.</p>
        <Link href="/" className="mt-6 inline-block text-blue-700 underline">
          Back to all cleats
        </Link>
        </main>
      </>
    );
  }

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-5xl px-6 py-12">
      {showSafetyNotice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 py-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="safety-notice-title"
        >
          <div className="max-h-full w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <h2
              id="safety-notice-title"
              className="text-2xl font-bold text-slate-900"
            >
              Best Exchange. Safe Exchange.
            </h2>

            <div className="mt-5 space-y-4 text-sm leading-6 text-slate-700">
              <p className="text-xs text-slate-500">Help2Play 1.0, Pilot 1 · November 30, 2026</p>

              <p>
                <strong>Identity:</strong> Help2Play doesn&apos;t verify anyone&apos;s identity.
              </p>

              <p>
                <strong>Trust your judgement:</strong> Check the equipment, and don&apos;t proceed if something feels wrong.
              </p>

              <p>
                <strong>Adults only:</strong> Parents or guardians arrange and complete the exchange. Never involve children directly.
              </p>

              <p>
                <strong>Meet in public:</strong> At the edge of a practice, before or after the session, or at a busy public place. Avoid isolated spots.
              </p>

              <p>
                <strong>Your responsibility:</strong> Help2Play only connects families. Items are given as is.
              </p>

              <p>
                <strong>Respect the clubs:</strong> Please don&apos;t approach players or coaches during a session.
              </p>

              <p>
                <strong>If something goes wrong:</strong> Use Report on any message or listing. In an emergency, call 911.
              </p>

              <p>
                By selecting Read and Agree, you confirm that you have read and understood this notice.
              </p>
            </div>

            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setShowSafetyNotice(false)}
                disabled={requesting}
                className="rounded-full border border-slate-300 px-5 py-3 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={confirmSafetyNotice}
                disabled={requesting}
                className="rounded-full bg-blue-700 px-5 py-3 font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                {requesting ? "Sending request..." : "Read and Agree"}
              </button>
            </div>
          </div>
        </div>
      )}

      <Link
        href="/"
        className="mb-8 inline-block text-sm text-blue-700 hover:underline"
      >
        ← Back to all cleats
      </Link>

      <div className="grid gap-10 md:grid-cols-2">
        <div className="overflow-hidden rounded-2xl border border-blue-100 bg-white">
          {photoUrl ? (
            <img
              src={photoUrl}
              alt={`${listing.brand || "Soccer"} cleats`}
              className="h-auto w-full object-cover"
            />
          ) : (
            <div className="flex aspect-square items-center justify-center text-7xl">
              ⚽
            </div>
          )}
        </div>

        <section>
          <p className="text-sm font-semibold uppercase tracking-wider text-blue-700">
            ALWAYS FREE
          </p>

          {listing.status !== "available" && (
            <div className={`mt-4 inline-flex -rotate-6 border-2 px-4 py-2 font-mono text-lg font-black uppercase tracking-[0.16em] ${listing.status === "reserved" ? "border-amber-700 text-amber-800" : "border-[#9f2525] text-[#9f2525]"}`}>
              {listing.status}
            </div>
          )}

          <h1 className="mt-3 text-4xl font-bold text-slate-900">
            {listing.brand || "Soccer cleats"}
          </h1>

          <p className="mt-4 text-lg text-slate-700">Size {listing.size}</p>

          <span className="mt-4 inline-block rounded-full bg-sky-100 px-3 py-1 text-sm text-sky-900">
            {listing.condition}
          </span>

          {listing.notes && (
            <div className="mt-8">
              <h2 className="text-lg font-semibold">About these cleats</h2>
              <p className="mt-2 whitespace-pre-wrap leading-7 text-slate-700">
                {listing.notes}
              </p>
            </div>
          )}

          <div className="mt-8">
            <h2 className="text-lg font-semibold">Handover options</h2>

            <ul className="mt-3 space-y-2 text-slate-700">
              {listing.handover_methods.map((method) => {
                const labels: Record<HandoverMethod, string> = {
                  weekday_practice: "Weekday practice",
                  weekend_practice: "Weekend practice",
                  public_place: "Public place (e.g. a coffee shop or community centre)",
                };

                return <li key={method}>✓ {labels[method]}</li>;
              })}
            </ul>
          </div>

          {listing.status === "available" ? (
            <>
          {userId && userId !== listing.owner_id && (
            <div className="mt-6 flex flex-wrap items-center gap-2">
              {reportedListingFor?.userId === userId && reportedListingFor.listingId === id ? (
                <span className="inline-flex rounded-full border border-amber-200 bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-900">
                  Reported
                </span>
              ) : <>
              <button
                type="button"
                onClick={() => setReportTarget({ type: "listing", id: listing.id })}
                className="rounded-full border border-pink-200 bg-pink-50 px-3 py-1.5 text-xs font-semibold text-pink-700 transition hover:bg-pink-100"
              >
                Report listing
              </button>
              {listing.listing_photos?.[0]?.id && (
                <button
                  type="button"
                  onClick={() => setReportTarget({ type: "photo", id: listing.listing_photos[0].id })}
                  className="rounded-full border border-pink-200 bg-pink-50 px-3 py-1.5 text-xs font-semibold text-pink-700 transition hover:bg-pink-100"
                >
                  Report photo
                </button>
              )}
              </>}
            </div>
          )}

          {userId === listing.owner_id ? (
            <div className="mt-8">
              <p className="text-sm text-slate-600">
                This is your listing.
              </p>

              <Link
                href={`/account?edit=${listing.id}`}
                className="mt-4 inline-block rounded-full bg-blue-700 px-6 py-3 font-semibold text-white hover:bg-blue-800"
              >
                Edit listing
              </Link>
            </div>
          ) : (
            <div className="mt-8">
              <label
                htmlFor="request-message"
                className="block font-semibold text-slate-900"
              >
                Message to the giver (required)
              </label>

              <textarea
                id="request-message"
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  if (e.target.value.trim()) setShowMessageRequired(false);
                }}
                required
                maxLength={500}
                rows={3}
                placeholder="Please introduce yourself and ask questions, if any"
                aria-invalid={showMessageRequired}
                aria-describedby={showMessageRequired ? "request-message-required" : undefined}
                className={`mt-2 w-full rounded-lg border p-3 ${
                  showMessageRequired ? "border-pink-300 bg-pink-50" : "border-slate-300"
                }`}
              />

              {showMessageRequired && (
                <p
                  id="request-message-required"
                  role="alert"
                  className="mt-2 rounded-lg border border-pink-200 bg-pink-50 px-3 py-2 text-sm text-pink-800"
                >
                  Please introduce yourself in a short message before requesting these cleats.
                </p>
              )}

              <p className="mt-1 text-sm text-slate-500">
                Maximum 500 characters.
              </p>

              <button
                type="button"
                onClick={handleRequest}
                disabled={requesting}
                className="mt-4 rounded-full bg-blue-700 px-6 py-3 font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                {requesting ? "Sending request..." : "Request these cleats"}
              </button>
            </div>
          )}

          {requestStatus && (() => {
            const successful = requestStatus === "The giver will be notified.";
            return (
              <div
                role="status"
                aria-live="polite"
                className={`mt-6 rounded-2xl border bg-white px-6 py-6 text-center shadow-sm ${
                  successful ? "border-green-200" : "border-amber-200"
                }`}
              >
                <div
                  aria-hidden="true"
                  className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full text-3xl font-bold ${
                    successful ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"
                  }`}
                >
                  {successful ? "✓" : "!"}
                </div>
                <h2 className="mt-5 text-xl font-extrabold text-[#142642]">
                  {successful ? "Request sent!" : "Your request needs attention"}
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-slate-600">
                  {requestStatus}
                </p>
              </div>
            );
          })()}
            </>
          ) : listing.status === "completed" ? (
            <p className="mt-8 rounded-xl bg-green-100 px-4 py-3 text-base font-semibold text-green-900">
              This pair has found a new home.
            </p>
          ) : null}

          {listing.status === "available" && reportTarget && (
            <ReportDialog
              targetType={reportTarget.type}
              targetId={reportTarget.id}
              onClose={() => setReportTarget(null)}
              onSubmitted={() => {
                if (typeof userId === "string" && userId.length > 0 && id) {
                  setReportedListingFor({ userId: userId as string, listingId: id });
                }
              }}
            />
          )}

          <Link
            href="/"
            className="mt-6 inline-block rounded-full bg-blue-700 px-6 py-3 font-semibold text-white hover:bg-blue-800"
          >
            Browse all cleats
          </Link>
        </section>
      </div>
      </main>
    </>
  );
}