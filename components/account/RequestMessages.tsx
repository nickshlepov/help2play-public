"use client";

import { useEffect, useState } from "react";
import ReportDialog, { type ReportTargetType } from "@/components/account/ReportDialog";

type RequestMessage = {
  id: string;
  sender_id: string | null;
  message_type: string;
  message: string;
  created_at: string;
};

type RequestMessagesProps = {
  messages: RequestMessage[];
  currentUserId: string;
  viewerRole: "Requester" | "Owner";

  requesterName?: string;
  ownerName?: string;

  unreadMessageIds?: string[];

  onMessageClick?: (messageId: string) => void;
  requestId?: string;
  otherParticipantId?: string;
};

export default function RequestMessages({
  messages,
  currentUserId,
  viewerRole,
  requesterName,
  ownerName,
  unreadMessageIds = [],
  onMessageClick,
}: RequestMessagesProps) {
  const [reportTarget, setReportTarget] = useState<{ type: ReportTargetType; id: string } | null>(null);
  const [reportedMessageIds, setReportedMessageIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;

    async function loadReportedMessages() {
      try {
        const response = await fetch("/api/reports", { cache: "no-store" });
        if (!response.ok) return;
        const result = await response.json();
        const ids = (result.reports ?? [])
          .filter((report: { target_type: string; target_id: string }) => report.target_type === "message")
          .map((report: { target_id: string }) => report.target_id);
        if (!cancelled) setReportedMessageIds(new Set(ids));
      } catch (error) {
        console.error("Reported-message status could not be loaded:", error);
      }
    }

    void loadReportedMessages();
    return () => { cancelled = true; };
  }, []);

  const sortedMessages = [...messages].sort(
    (a, b) =>
      new Date(a.created_at).getTime() -
      new Date(b.created_at).getTime()
  );

  const unreadIds = new Set(unreadMessageIds);

  function formatDateTime(value: string) {
    return new Date(value).toLocaleString("en-CA", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }

  function getParticipantName(message: RequestMessage) {
    if (message.sender_id === currentUserId) {
      return "You";
    }

    if (viewerRole === "Requester") {
      return ownerName?.trim() || "Owner";
    }

    return requesterName?.trim() || "Requester";
  }

  function getParticipantRole(message: RequestMessage) {
    if (message.sender_id === currentUserId) {
      return viewerRole;
    }

    return viewerRole === "Requester"
      ? "Owner"
      : "Requester";
  }

  function getMessageLabel(message: RequestMessage) {
    if (message.message_type === "conversation" && message.sender_id === null) {
      return "Message removed";
    }

    switch (message.message_type) {
      case "acceptance":
        return "Request accepted";

      case "unavailable":
        return "HELP2PLAY · AUTOMATIC MESSAGE";

      case "cancellation":
        return "Exchange cancelled";

      case "handover":
        return "Handover update";

      case "conversation":
        return null;

      default:
        return "Exchange update";
    }
  }

  function isSystemMessage(message: RequestMessage) {
    return message.message_type !== "conversation" || message.sender_id === null;
  }

  return (
    <div className="mt-4 space-y-3 border-t border-blue-100 pt-3">
      {sortedMessages.map((item) => {
        const isSystem = isSystemMessage(item);
        const isOwnMessage = item.sender_id === currentUserId;
        const isUnread = unreadIds.has(item.id);

        const participantName = getParticipantName(item);
        const participantRole = getParticipantRole(item);
        const systemLabel = getMessageLabel(item);

        const cardClassName = isSystem
          ? "rounded-xl border border-amber-200 bg-amber-50 p-3"
          : isOwnMessage
            ? "rounded-xl bg-blue-100 p-3"
            : "rounded-xl bg-slate-50 p-3";

        const content = (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p
                className={`text-xs font-bold uppercase tracking-wide ${
                  isSystem
                    ? "text-amber-800"
                    : "text-[#214477]"
                }`}
              >
                {isSystem
                  ? systemLabel
                  : `${participantName} · ${participantRole}`}
              </p>

              {isUnread && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-500 px-2.5 py-1 text-xs font-bold text-white">
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full bg-white"
                  />
                  Unread
                </span>
              )}
            </div>

            <p
              className={`mt-1 whitespace-pre-wrap break-words text-left text-sm ${
                isSystem
                  ? "text-amber-950"
                  : "text-slate-700"
              }`}
            >
              {item.message}
            </p>

            <p className="mt-2 text-left text-xs text-slate-500">
              {formatDateTime(item.created_at)}
            </p>

            {isUnread && onMessageClick && (
              <p className="mt-1 text-left text-xs text-slate-400">
                Click to mark as read
              </p>
            )}
          </>
        );

        return (
          <div
            key={item.id}
            className={cardClassName}
          >
            {onMessageClick ? (
              <button
                type="button"
                onClick={() => onMessageClick(item.id)}
                aria-label={
                  isUnread
                    ? `Mark message from ${participantName} as read`
                    : `View message from ${participantName}`
                }
                className="block w-full rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-[#2864c5] focus-visible:ring-offset-2"
              >
                {content}
              </button>
            ) : (
              content
            )}
            {!isSystem && !isOwnMessage && (
              <div className="mt-2 text-right">
                {reportedMessageIds.has(item.id) ? (
                  <span className="inline-flex rounded-full border border-amber-200 bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-900">
                    Reported
                  </span>
                ) : (
                  <button type="button" onClick={() => setReportTarget({ type: "message", id: item.id })} className="rounded-full border border-pink-200 bg-pink-50 px-3 py-1.5 text-xs font-semibold text-pink-700 transition hover:bg-pink-100">Report message</button>
                )}
              </div>
            )}
          </div>
        );
      })}
      {reportTarget && (
        <ReportDialog
          targetType={reportTarget.type}
          targetId={reportTarget.id}
          onClose={() => setReportTarget(null)}
          onSubmitted={() => setReportedMessageIds((current) => new Set(current).add(reportTarget.id))}
        />
      )}
    </div>
  );
}