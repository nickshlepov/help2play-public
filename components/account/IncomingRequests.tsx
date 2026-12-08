"use client";

import { useEffect, useState } from "react";
import StatusBadge from "@/components/account/StatusBadge";
import RequestMessages from "@/components/account/RequestMessages";

type IncomingRequest = {
  id: string;
  listing_id: string;
  status: string;
  created_at: string;
  owner_confirmed_at: string | null;
  requester_confirmed_at: string | null;
  requester_last_read_at: string | null;
  owner_last_read_at: string | null;
  message: string | null;
  messages: {
    id: string;
    sender_id: string | null;
    message_type: string;
    message: string;
    created_at: string;
  }[];
  listing: {
    brand: string | null;
    size: string;
  } | null;
};

type IncomingRequestsProps = {
  requests: IncomingRequest[];
  currentUserId: string;
  busyRequestId: string | null;

  requesterNames: Record<string, string>;
  requesterIds: Record<string, string>;
  unreadMessageIds: Record<string, string[]>;
  hasUnreadPastRequests: boolean;

  onAccept: (requestId: string) => void;
  onDecline: (requestId: string) => void;
  onCancelExchange: (requestId: string) => void;
  onConfirmHandover: (requestId: string) => void;

  onSendMessage: (
    requestId: string,
    message: string
  ) => Promise<string | null>;

  onMessageClick: (
    requestId: string,
    messageId: string
  ) => Promise<void>;
};

export default function IncomingRequests({
  requests,
  currentUserId,
  busyRequestId,
  requesterNames,
  requesterIds,
  unreadMessageIds,
  hasUnreadPastRequests,
  onAccept,
  onDecline,
  onCancelExchange,
  onConfirmHandover,
  onSendMessage,
  onMessageClick,
}: IncomingRequestsProps) {
  const [messageDrafts, setMessageDrafts] = useState<
    Record<string, string>
  >({});

  const [sendingMessageRequestId, setSendingMessageRequestId] =
    useState<string | null>(null);

  const [messageErrors, setMessageErrors] = useState<
    Record<string, string>
  >({});
  const [declineConfirmationRequestId, setDeclineConfirmationRequestId] =
    useState<string | null>(null);

  const [currentTime, setCurrentTime] = useState<number | null>(null);
  const [activeIncomingOpen, setActiveIncomingOpen] = useState(true);
  const [pastIncomingOpen, setPastIncomingOpen] = useState(false);

  useEffect(() => {
    let intervalId: number | undefined;

    const timeoutId = window.setTimeout(() => {
      setCurrentTime(Date.now());
      intervalId = window.setInterval(() => {
        setCurrentTime(Date.now());
      }, 1000);
    }, 0);

    return () => {
      window.clearTimeout(timeoutId);

      if (intervalId !== undefined) {
        window.clearInterval(intervalId);
      }
    };
  }, []);

  function formatDate(value: string) {
    return new Date(value).toLocaleDateString("en-CA", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }

  function formatDateTime(value: string) {
    return new Date(value).toLocaleString("en-CA", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }

  const sortOldestFirst = (
    a: IncomingRequest,
    b: IncomingRequest
  ) =>
    new Date(a.created_at).getTime() -
    new Date(b.created_at).getTime();

  const pendingRequests = requests
    .filter((request) => request.status === "pending")
    .sort(sortOldestFirst);

  const acceptedRequests = requests
    .filter((request) => request.status === "accepted")
    .sort(sortOldestFirst);

  const closedRequests = requests
    .filter(
      (request) => !["pending", "accepted"].includes(request.status)
    )
    .sort(sortOldestFirst);

  const activeRequestCount =
    pendingRequests.length + acceptedRequests.length;

  function renderRequest(
    request: IncomingRequest,
    requestNumber?: number
  ) {
    const isBusy = busyRequestId === request.id;
    const isPending = request.status === "pending";
    const canSendMessage =
      request.status === "pending" ||
      request.status === "accepted";

    const ownerConfirmed =
      request.owner_confirmed_at !== null;

    const requesterConfirmed =
      request.requester_confirmed_at !== null;

    const firstConfirmation = [
      request.owner_confirmed_at,
      request.requester_confirmed_at,
    ]
      .filter(
        (value): value is string => value !== null
      )
      .sort(
        (a, b) =>
          new Date(a).getTime() -
          new Date(b).getTime()
      )[0];

    const deadline = firstConfirmation
      ? new Date(
          new Date(firstConfirmation).getTime() +
            72 * 60 * 60 * 1000
        )
      : null;

    const deadlinePassed =
      deadline !== null &&
      currentTime !== null &&
      currentTime >= deadline.getTime();

    const draft = messageDrafts[request.id] ?? "";

    return (
      <article
        key={request.id}
        className="rounded-2xl border border-blue-100 bg-white p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            {requestNumber !== undefined && (
              <p className="mb-2 text-lg font-extrabold text-[#2864c5]">
                Request #{requestNumber}
              </p>
            )}

            <h3 className="font-extrabold">
              {request.listing?.brand || "Soccer cleats"}
            </h3>

            <p className="mt-1 text-sm text-slate-600">
              {request.listing
                ? `Size ${request.listing.size}`
                : "Listing details unavailable"}
            </p>

            <p className="mt-1 text-xs text-slate-500">
              Requested {formatDate(request.created_at)}
            </p>
          </div>

          <StatusBadge status={request.status} />
        </div>

        <RequestMessages
          messages={request.messages}
          currentUserId={currentUserId}
          viewerRole="Owner"
          requesterName={requesterNames[request.id]}
          requestId={request.id}
          otherParticipantId={requesterIds[request.id]}
          unreadMessageIds={unreadMessageIds[request.id] ?? []}
          onMessageClick={(messageId) =>
            onMessageClick(request.id, messageId)
          }
        />

        {canSendMessage && (
          <div className="mt-4 border-t border-blue-100 pt-4">
            <label
              htmlFor={`conversation-message-${request.id}`}
              className="block text-sm font-bold text-slate-700"
            >
              Your message
            </label>

            <textarea
              id={`conversation-message-${request.id}`}
              value={draft}
              onChange={(event) => {
                setMessageDrafts((current) => ({
                  ...current,
                  [request.id]: event.target.value,
                }));

                setMessageErrors((current) => ({
                  ...current,
                  [request.id]: "",
                }));
              }}
              maxLength={500}
              rows={3}
              aria-describedby={`conversation-help-${request.id}`}
              placeholder="Write a message to the requester..."
              disabled={
                sendingMessageRequestId === request.id
              }
              className="mt-2 w-full rounded-xl border border-slate-300 p-3 text-sm outline-none focus:border-[#2864c5] disabled:bg-slate-50"
            />

            <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
              <p
                id={`conversation-help-${request.id}`}
                className="text-xs text-slate-500"
              >
                {draft.length}/500 characters
              </p>

              <button
                type="button"
                disabled={
                  sendingMessageRequestId === request.id ||
                  !draft.trim() ||
                  draft.trim().length > 500
                }
                onClick={async () => {
                  const message = draft.trim();

                  if (!message) return;

                  setSendingMessageRequestId(request.id);

                  setMessageErrors((current) => ({
                    ...current,
                    [request.id]: "",
                  }));

                  try {
                    const error = await onSendMessage(
                      request.id,
                      message
                    );

                    if (error) {
                      setMessageErrors((current) => ({
                        ...current,
                        [request.id]: error,
                      }));
                    } else {
                      setMessageDrafts((current) => ({
                        ...current,
                        [request.id]: "",
                      }));
                    }
                  } catch {
                    setMessageErrors((current) => ({
                      ...current,
                      [request.id]:
                        "We couldn't send your message. Please try again.",
                    }));
                  } finally {
                    setSendingMessageRequestId(null);
                  }
                }}
                className="rounded-full bg-[#2864c5] px-5 py-2 text-sm font-bold text-white hover:bg-[#1f52a5] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {sendingMessageRequestId === request.id
                  ? "Sending…"
                  : "Send message"}
              </button>
            </div>

            {messageErrors[request.id] && (
              <p
                role="alert"
                className="mt-2 text-sm text-red-600"
              >
                {messageErrors[request.id]}
              </p>
            )}
          </div>
        )}

        {!canSendMessage && (
          <p className="mt-4 border-t border-blue-100 pt-4 text-sm text-slate-500">
            This conversation is read-only.
          </p>
        )}

        {isPending && (
          <div className="mt-4 border-t border-blue-100 pt-4">
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={isBusy || busyRequestId !== null}
                onClick={() => onAccept(request.id)}
                className="rounded-full bg-[#2864c5] px-5 py-2 text-sm font-bold text-white hover:bg-[#1f52a5] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isBusy ? "Processing…" : "Accept request"}
              </button>
              <button
                type="button"
                disabled={busyRequestId !== null}
                onClick={() => setDeclineConfirmationRequestId(request.id)}
                className="rounded-full border border-red-200 px-5 py-2 text-sm font-bold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Decline request
              </button>
            </div>

            {declineConfirmationRequestId === request.id && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
                <p className="text-sm font-semibold text-slate-800">
                  Are you sure you want to decline this request? The requester will be notified, and this action cannot be undone.
                </p>
                <div className="mt-4 flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={busyRequestId !== null}
                    onClick={() => onDecline(request.id)}
                    className="rounded-full bg-red-700 px-5 py-2 text-sm font-bold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isBusy ? "Declining…" : "Confirm decline"}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setDeclineConfirmationRequestId(null)}
                    className="rounded-full border border-slate-300 bg-white px-5 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {request.status === "accepted" && (
          <div className="mt-4 border-t border-blue-100 pt-4">
            <h4 className="font-bold text-slate-800">
              Handover confirmation
            </h4>

            {!firstConfirmation && (
              <p className="mt-2 text-sm text-slate-600">
                Once the cleats have been handed over, confirm
                the exchange here.
              </p>
            )}

            {ownerConfirmed && (
              <p className="mt-2 text-sm text-green-800">
                You confirmed the handover. Awaiting the
                requester&apos;s confirmation.
              </p>
            )}

            {!ownerConfirmed && requesterConfirmed && (
              <p className="mt-2 text-sm text-blue-800">
                The requester has confirmed the handover.
                Please confirm it as well.
              </p>
            )}

            {firstConfirmation && deadline && (
              <div className="mt-3 rounded-xl bg-slate-50 p-3">
                <p className="text-sm text-slate-700">
                  First confirmation:{" "}
                  {formatDateTime(firstConfirmation)}
                </p>

                {deadlinePassed ? (
                  <p className="mt-1 text-sm font-bold text-amber-800">
                    Completion is due. The exchange will be
                    completed automatically.
                  </p>
                ) : (
                  <p className="mt-1 text-sm text-slate-600">
                    Automatic completion after:{" "}
                    {formatDateTime(deadline.toISOString())}
                  </p>
                )}
              </div>
            )}

            {!ownerConfirmed && !deadlinePassed && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onConfirmHandover(request.id)}
                className="mt-3 rounded-full bg-[#2864c5] px-5 py-2 text-sm font-bold text-white hover:bg-[#1f52a5] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isBusy ? "Processing…" : "Confirm handover"}
              </button>
            )}

            {ownerConfirmed &&
              !requesterConfirmed &&
              !deadlinePassed && (
                <p className="mt-3 text-sm text-slate-500">
                  No further action is needed from you. The exchange
                  will be completed automatically after the 72-hour period
                  unless the requester confirms earlier.
                </p>
              )}

            {!firstConfirmation && (
              <div className="mt-4">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onCancelExchange(request.id)}
                  className="rounded-full border border-red-200 px-4 py-2 text-sm font-bold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isBusy ? "Cancelling…" : "Cancel exchange"}
                </button>
              </div>
            )}
          </div>
        )}
      </article>
    );
  }

  return (
    <section className="mt-12">
      <h2 className="text-2xl font-extrabold">
        Incoming requests
      </h2>

      {requests.length === 0 ? (
        <div className="mt-4 rounded-2xl border border-blue-100 bg-white p-6">
          <p className="font-bold">No incoming requests yet.</p>
          <p className="mt-2 text-sm text-slate-600">
            Requests for your cleats will appear here.
          </p>
        </div>
      ) : (
        <div className="mt-4 space-y-6">
          {activeRequestCount > 0 && (
            <details
              open={activeIncomingOpen}
              onToggle={(event) =>
                setActiveIncomingOpen(event.currentTarget.open)
              }
            >
              <summary className="mb-3 flex cursor-pointer items-center gap-2 text-lg font-bold">
                <span>Active Incoming requests ({activeRequestCount})</span>
                {!activeIncomingOpen && requests.some(
                  (request) =>
                    ["pending", "accepted"].includes(request.status) &&
                    (unreadMessageIds[request.id]?.length ?? 0) > 0
                ) && (
                  <span
                    aria-label="Unread messages in active incoming requests"
                    title="Unread messages in active incoming requests"
                    className="h-2.5 w-2.5 shrink-0 rounded-full bg-orange-500"
                  />
                )}
              </summary>

              <div className="space-y-6">
                {pendingRequests.length > 0 && (
                  <div>
                    <h4 className="mb-3 text-base font-bold">
                      Pending ({pendingRequests.length})
                    </h4>
                    <div className="space-y-3">
                      {pendingRequests.map((request, index) =>
                        renderRequest(request, index + 1)
                      )}
                    </div>
                  </div>
                )}

                {acceptedRequests.length > 0 && (
                  <div>
                    <h4 className="mb-3 text-base font-bold">
                      Accepted ({acceptedRequests.length})
                    </h4>
                    <div className="space-y-3">
                      {acceptedRequests.map((request) =>
                        renderRequest(request)
                      )}
                    </div>
                  </div>
                )}
              </div>
            </details>
          )}

          {closedRequests.length > 0 && (
            <details
              open={pastIncomingOpen}
              onToggle={(event) =>
                setPastIncomingOpen(event.currentTarget.open)
              }
            >
              <summary className="flex cursor-pointer items-center gap-2 rounded-xl border border-blue-100 bg-white p-4 font-bold text-slate-600 hover:bg-blue-50">
                <span>Past Incoming requests ({closedRequests.length})</span>
                {!pastIncomingOpen && hasUnreadPastRequests && (
                  <span
                    aria-label="Unread messages in past incoming requests"
                    title="Unread messages in past incoming requests"
                    className="h-2.5 w-2.5 shrink-0 rounded-full bg-orange-500"
                  />
                )}
              </summary>

              <div className="mt-3 space-y-3">
                {closedRequests.map((request) => renderRequest(request))}
              </div>
            </details>
          )}
        </div>
      )}
    </section>
  );
}