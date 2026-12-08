"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import SiteHeader from "@/components/SiteHeader";
import SignOutConfirmDialog from "@/components/SignOutConfirmDialog";
import IncomingRequests from "@/components/account/IncomingRequests";
import StatusBadge from "@/components/account/StatusBadge";
import RequestMessages from "@/components/account/RequestMessages";
import { CONDITIONS } from "@/lib/listings/constants";
import WithdrawListingDialog from "@/components/account/WithdrawListingDialog";
import CancelExchangeDialog from "@/components/account/CancelExchangeDialog";
import ListingEditForm from "@/components/account/ListingEditForm";

type Profile = {
  first_name: string;
  last_name: string | null;
  phone: string | null;
};

type Listing = {
  id: string;
  brand: string | null;
  size: string;
  condition: string;
  notes: string | null;
  handover_methods: string[];
  status: string;
  created_at: string;
  photoPath: string | null;
  photoUrl: string | null;
};


type Request = {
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

type ConversationParticipant = {
  user_id: string;
  first_name: string | null;
  last_name: string | null;
};

type EditForm = {
  brand: string;
  size: string;
  condition: string;
  notes: string;
  handoverMethods: string[];
};

export default function AccountPage() {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [activeMyRequestsOpen, setActiveMyRequestsOpen] = useState(true);
  const [pastMyRequestsOpen, setPastMyRequestsOpen] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [email, setEmail] = useState("");
  const [pendingEmail, setPendingEmail] = useState("");
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [conversationParticipants, setConversationParticipants] = useState<
    Record<string, ConversationParticipant | null>
  >({});
  const [requestMessageDrafts, setRequestMessageDrafts] = useState<
    Record<string, string>
  >({});
  const [sendingRequestMessageId, setSendingRequestMessageId] =
    useState<string | null>(null);
  const [requestMessageErrors, setRequestMessageErrors] = useState<
    Record<string, string>
  >({});

  const [listings, setListings] = useState<Listing[]>([]);
  const [requests, setRequests] = useState<Request[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<IncomingRequest[]>([]);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [cancelExchangeRequestId, setCancelExchangeRequestId] =
    useState<string | null>(null);
  const [cancellationMessage, setCancellationMessage] = useState("");
  const [handoverConfirmationRequestId, setHandoverConfirmationRequestId] =
    useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<EditForm | null>(null);
  const [editMessage, setEditMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [showAdultConfirmation, setShowAdultConfirmation] =
    useState(false);
  const [safetyNoticeRequestId, setSafetyNoticeRequestId] =
    useState<string | null>(null);
  const [listingToWithdraw, setListingToWithdraw] =
    useState<Listing | null>(null);
  const [withdrawMessage, setWithdrawMessage] = useState("");
  const [withdrawing, setWithdrawing] = useState(false);
  const [showDeleteAccount, setShowDeleteAccount] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const isDeleteConfirmationValid =
    deleteConfirmation.replace(/\s+/g, "").toUpperCase() === "DELETE";
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState("");

  const loadAccount = useCallback(async () => {
    setLoading(true);
    setError("");

    const { data: authData, error: authError } =
      await supabase.auth.getUser();

    if (authError || !authData.user) {
      router.replace("/login");
      return;
    }

    const user = authData.user;
    setEmail(user.email ?? "");
    setPendingEmail(user.new_email ?? "");
    setCurrentUserId(user.id);

    const { data: profileData, error: profileError } = await supabase
      .from("parent_contacts")
      .select("first_name, last_name, phone")
      .eq("user_id", user.id)
      .maybeSingle();

    if (profileError) {
      console.error("Profile loading error:", profileError);
      setError("We couldn't load your profile. Please try again.");
      setLoading(false);
      return;
    }

    if (!profileData || !profileData.first_name?.trim()) {
      router.replace("/profile?next=%2Faccount");
      return;
    }

    setProfile(profileData as Profile);

    const [listingsResult, requestsResult, incomingResult, messagesResult] = await Promise.all([
      supabase
        .from("cleat_listings")
        .select(
          "id, brand, size, condition, notes, handover_methods, status, created_at"
        )
        .eq("owner_id", user.id)
        .order("created_at", { ascending: false }),

      supabase
        .from("cleat_reservations")
        .select(`
          id,
          listing_id,
          status,
          created_at,
          message,
          owner_confirmed_at,
          requester_confirmed_at,
          requester_last_read_at,
          owner_last_read_at
        `)
        .eq("requester_id", user.id)
        .order("created_at", { ascending: false }),

      supabase
        .from("cleat_reservations")
        .select(`
            id,
            listing_id,
            status,
            created_at,
            message,
            owner_confirmed_at,
            requester_confirmed_at,
            requester_last_read_at,
            owner_last_read_at,
            listing:cleat_listings!inner (
            brand,
            size,
            owner_id
            )
        `)
        .eq("listing.owner_id", user.id)
        .order("created_at", { ascending: false }),

      supabase
        .from("cleat_messages")
        .select("id, reservation_id, sender_id, message_type, message, created_at")
        .order("created_at", { ascending: true }),
    ]);

    if (
      listingsResult.error ||
      requestsResult.error ||
      incomingResult.error ||
      messagesResult.error
    ) {
      console.error("Account loading error:", {
        listings: listingsResult.error?.message,
        requests: requestsResult.error?.message,
        incoming: incomingResult.error?.message,
        messages: messagesResult.error?.message,
      });


      setError("We couldn't load your account. Please try again.");
      setLoading(false);
      return;
    }


    const rawListings = (listingsResult.data ?? []) as Omit<
      Listing,
      "photoPath" | "photoUrl"
    >[];

    let photoByListingId = new Map<
      string,
      { storagePath: string; signedUrl: string | null }
    >();

    if (rawListings.length > 0) {
      const listingIds = rawListings.map((listing) => listing.id);

      const { data: photoRecords, error: photosError } = await supabase
        .from("listing_photos")
        .select("listing_id, storage_path")
        .in("listing_id", listingIds);

      if (photosError) {
        console.error("Failed to load listing photos:", photosError);
        setError("We couldn't load your account. Please try again.");
        setLoading(false);
        return;
      }

      const signedPhotoResults = await Promise.all(
        (photoRecords ?? []).map(async (photo) => {
          const { data, error } = await supabase.storage
            .from("cleat-photos")
            .createSignedUrl(photo.storage_path, 60 * 60);

          if (error) {
            console.error(
              `Failed to create signed URL for listing ${photo.listing_id}:`,
              error
            );
          }

          return {
            listingId: photo.listing_id,
            storagePath: photo.storage_path,
            signedUrl: data?.signedUrl ?? null,
          };
        })
      );

      photoByListingId = new Map(
        signedPhotoResults.map((photo) => [
          photo.listingId,
          {
            storagePath: photo.storagePath,
            signedUrl: photo.signedUrl,
          },
        ])
      );
    }

    const loadedListings: Listing[] = rawListings.map((listing) => {
      const photo = photoByListingId.get(listing.id);

      return {
        ...listing,
        photoPath: photo?.storagePath ?? null,
        photoUrl: photo?.signedUrl ?? null,
      };
    });

    setListings(loadedListings);

    const editListingId = new URLSearchParams(
        window.location.search
        ).get("edit");

        const requestedListing = loadedListings.find(
        (listing) => listing.id === editListingId
        );

        if (requestedListing?.status === "available") {
        startEditing(requestedListing);
        }

    const { data: listingDetails, error: detailsError } = await supabase.rpc(
      "get_my_requested_listing_details"
    );

    if (detailsError) {
      console.error("Failed to load requested listing details:", detailsError);
      setError("We couldn't load your account. Please try again.");
      setLoading(false);
      return;
    }

    const detailsByListingId = new Map(
      (listingDetails ?? []).map((item: { listing_id: string; brand: string | null; size: string }) => [
        item.listing_id,
        { brand: item.brand, size: item.size },
      ])
    );

const messagesByReservationId = new Map<
  string,
  Request["messages"]
>();

for (const item of messagesResult.data ?? []) {
  const messages = messagesByReservationId.get(item.reservation_id) ?? [];

  messages.push({
    id: item.id,
    sender_id: item.sender_id,
    message_type: item.message_type,
    message: item.message,
    created_at: item.created_at,
  });

  messagesByReservationId.set(item.reservation_id, messages);
}

const loadedRequests = (requestsResult.data ?? []).map((request) => ({
  ...request,
  listing: detailsByListingId.get(request.listing_id) ?? null,
  messages: messagesByReservationId.get(request.id) ?? [],
})) as Request[];

    const loadedIncomingRequests = (incomingResult.data ?? []).map((request) => ({
      ...request,
      messages: messagesByReservationId.get(request.id) ?? [],
    })) as unknown as IncomingRequest[];

    // Fetch only the other participant's limited profile fields. The RPC
    // deliberately does not expose phone numbers or email addresses.
    const reservationIds = Array.from(new Set([
      ...loadedRequests.map((request) => request.id),
      ...loadedIncomingRequests.map((request) => request.id),
    ]));

    const participantEntries = await Promise.all(
      reservationIds.map(async (reservationId) => {
        const { data, error } = await supabase.rpc(
          "get_cleat_conversation_participant_profile",
          { p_reservation_id: reservationId }
        );

        if (error) {
          console.error(
            "Conversation participant profile loading failed:",
            reservationId,
            error
          );
          return [reservationId, null] as const;
        }

        const participant = Array.isArray(data) ? data[0] : data;
        return [
          reservationId,
          participant ? (participant as ConversationParticipant) : null,
        ] as const;
      })
    );

    setConversationParticipants(
      Object.fromEntries(participantEntries)
    );
    setRequests(loadedRequests);
    setIncomingRequests(loadedIncomingRequests);
    setLoading(false);
  }, [router]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      void loadAccount();
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, [loadAccount]);

  useEffect(() => {
    if (!currentUserId || loading) return;

    // Remember the current status of each reservation so we can
    // distinguish status changes from ordinary read-receipt updates.
    const reservationStatuses = new Map<string, string>();

    requests.forEach((request) => {
      reservationStatuses.set(request.id, request.status);
    });

    incomingRequests.forEach((request) => {
      reservationStatuses.set(request.id, request.status);
    });

    const channel = supabase
      .channel(`account-realtime-${currentUserId}`)

      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "cleat_messages",
        },
        (payload) => {
          const message = payload.new as {
            id: string;
            reservation_id: string;
            sender_id: string | null;
            message_type: string;
            message: string;
            created_at: string;
          };

          const appendMessage = (messages: Request["messages"]) => {
            if (messages.some((item) => item.id === message.id)) {
              return messages;
            }

            return [...messages, {
              id: message.id,
              sender_id: message.sender_id,
              message_type: message.message_type,
              message: message.message,
              created_at: message.created_at,
            }];
          };

          setRequests((current) =>
            current.map((request) =>
              request.id === message.reservation_id
                ? {
                    ...request,
                    messages: appendMessage(request.messages),
                  }
                : request
            )
          );

          setIncomingRequests((current) =>
            current.map((request) =>
              request.id === message.reservation_id
                ? {
                    ...request,
                    messages: appendMessage(request.messages),
                  }
                : request
            )
          );
        }
      )

      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "cleat_reservations",
        },
        () => {
          void loadAccount();
        }
      )

      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "cleat_reservations",
        },
        (payload) => {
          const reservation = payload.new as {
            id: string;
            status: string;
            owner_confirmed_at: string | null;
            requester_confirmed_at: string | null;
            requester_last_read_at: string | null;
            owner_last_read_at: string | null;
          };

          const previousStatus = reservationStatuses.get(reservation.id);
          const statusChanged =
            previousStatus !== undefined &&
            previousStatus !== reservation.status;

          // Keep the cache current.
          reservationStatuses.set(reservation.id, reservation.status);

          // Update reservation data, including handover confirmations.
          setRequests((current) =>
            current.map((request) =>
              request.id === reservation.id
                ? {
                    ...request,
                    status: reservation.status,
                    owner_confirmed_at: reservation.owner_confirmed_at,
                    requester_confirmed_at: reservation.requester_confirmed_at,
                    requester_last_read_at: reservation.requester_last_read_at,
                    owner_last_read_at: reservation.owner_last_read_at,
                  }
                : request
            )
          );

          setIncomingRequests((current) =>
            current.map((request) =>
              request.id === reservation.id
                ? {
                    ...request,
                    status: reservation.status,
                    owner_confirmed_at: reservation.owner_confirmed_at,
                    requester_confirmed_at: reservation.requester_confirmed_at,
                    requester_last_read_at: reservation.requester_last_read_at,
                    owner_last_read_at: reservation.owner_last_read_at,
                  }
                : request
            )
          );

          // A genuine status transition also affects listing availability.
          if (statusChanged) {
            void loadAccount();
          }
        }
      )

      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.error("Account Realtime subscription failed:", status);
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [currentUserId, loading]);

  function getOwnParticipantName() {
    if (!profile) return "You";
    return [profile.first_name, profile.last_name]
      .filter(Boolean)
      .join(" ") || "You";
  }

  function getOtherParticipantName(reservationId: string) {
    const participant = conversationParticipants[reservationId];
    if (!participant) return "Former member";

    const name = [participant.first_name, participant.last_name]
      .filter(Boolean)
      .join(" ");
    return name || "Participant";
  }

  function getUnreadMessageIds(
    messages: Request["messages"],
    lastReadAt: string | null
  ) {
    const lastReadTime = lastReadAt
      ? new Date(lastReadAt).getTime()
      : Number.NEGATIVE_INFINITY;

    return messages
      .filter((message) => {
        // A participant's own messages are never unread. System events
        // (sender_id null) are unread independently for both participants.
        if (message.sender_id === currentUserId) return false;
        return new Date(message.created_at).getTime() > lastReadTime;
      })
      .map((message) => message.id);
  }

  function getRequestUnreadMessageIds(
    request: { status: string; messages: Request["messages"] },
    lastReadAt: string | null
  ) {
    if (["completed", "cancelled", "canceled"].includes(request.status)) {
      return [];
    }

    return getUnreadMessageIds(request.messages, lastReadAt);
  }

  async function handleMessageClick(
    requestId: string,
    messageId: string,
    viewerRole: "Requester" | "Owner"
  ) {
    const conversation = viewerRole === "Requester"
      ? requests.find((request) => request.id === requestId)
      : incomingRequests.find((request) => request.id === requestId);
    if (!conversation) return;

    const lastReadAt = viewerRole === "Requester"
      ? conversation.requester_last_read_at
      : conversation.owner_last_read_at;
    const unreadIds = getUnreadMessageIds(
      conversation.messages,
      lastReadAt
    );
    if (!unreadIds.includes(messageId)) return;

    const selectedMessage = conversation.messages.find(
      (message) => message.id === messageId
    );
    if (!selectedMessage) return;

    const { error } = await supabase.rpc(
      "mark_cleat_conversation_read",
      {
        p_reservation_id: requestId,
        p_message_id: messageId,
      }
    );

    if (error) {
      console.error("Mark conversation read failed:", error);
      setError("We couldn't update the conversation's read status. Please try again.");
      return;
    }

    const newReadAt = selectedMessage.created_at;
    if (viewerRole === "Requester") {
      setRequests((current) => current.map((request) =>
        request.id === requestId
          ? { ...request, requester_last_read_at: newReadAt }
          : request
      ));
    } else {
      setIncomingRequests((current) => current.map((request) =>
        request.id === requestId
          ? { ...request, owner_last_read_at: newReadAt }
          : request
      ));
    }
  }

  async function handleDeleteAccount() {
    if (!isDeleteConfirmationValid || deletingAccount) return;

    setDeletingAccount(true);
    setDeleteAccountError("");

    try {
      const response = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        setDeleteAccountError(
          typeof result.error === "string"
            ? result.error
            : "Your account could not be deleted. Please try again."
        );
        setDeletingAccount(false);
        return;
      }

      try {
        window.sessionStorage.setItem("help2play_account_deleted", "1");
      } catch {
        // Storage unavailable: no message to show.
      }
      await supabase.auth.signOut({ scope: "local" });
      router.replace("/");
      router.refresh();
    } catch (error) {
      console.error("Account deletion request failed:", error);
      setDeleteAccountError("Your account could not be deleted. Please try again.");
      setDeletingAccount(false);
    }
  }

  function handleAcceptRequest(requestId: string) {
    if (busyRequestId) return;

    setError("");
    setSuccess("");
    setSafetyNoticeRequestId(requestId);
  }

  async function handleDeclineRequest(requestId: string) {
    if (busyRequestId) return;

    setError("");
    setSuccess("");
    setBusyRequestId(requestId);

    try {
      const response = await fetch("/api/text-safety", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "decline", reservationId: requestId }),
      });
      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        console.error("Decline request failed:", result.error);
        throw new Error(
          "We couldn't decline this request. It may no longer be pending. Please reload and try again."
        );
      }

      setSuccess("Request declined.");
      await loadAccount();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Something went wrong while declining the request."
      );
    } finally {
      setBusyRequestId(null);
    }
  }

  async function confirmSafetyNotice() {
    if (!safetyNoticeRequestId || busyRequestId) return;

    const requestId = safetyNoticeRequestId;
    setSafetyNoticeRequestId(null);
    setBusyRequestId(requestId);

    try {
      const response = await fetch("/api/text-safety", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "accept", reservationId: requestId }),
      });
      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        console.error("Accept request failed:", result.error);
        throw new Error(
          "We couldn't accept this request. The listing may no longer be available. Please reload and try again."
        );
      }

      setSuccess("Request accepted. The cleats are now reserved.");

      try {
        const response = await fetch("/api/notifications/accepted", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ reservationId: requestId }),
        });

        if (!response.ok) {
          console.error("Requester acceptance notification failed.");
        }
      } catch (notificationError) {
        console.error(
          "Requester acceptance notification failed:",
          notificationError
        );
      }

      await loadAccount();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Something went wrong while accepting the request."
      );
    } finally {
      setBusyRequestId(null);
    }
  }

  
  async function handleSendMessage(
    requestId: string,
    message: string
  ): Promise<string | null> {
    const trimmedMessage = message.trim();

    if (!trimmedMessage || trimmedMessage.length > 500) {
      return "Messages must contain between 1 and 500 characters.";
    }

    try {
      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (authError || !authData.user) {
        return "Your session has expired. Please sign in again.";
      }

      const response = await fetch("/api/text-safety", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "message", reservationId: requestId, message: trimmedMessage }),
      });
      const result = await response.json().catch(() => ({}));
      const newMessage = result.message;

      if (!response.ok || !newMessage) {
        return typeof result.error === "string" ? result.error : "We couldn't send your message. Please try again.";
      }

      setRequests((current) =>
        current.map((request) =>
          request.id === requestId
            ? { ...request, messages: [...request.messages, newMessage] }
            : request
        )
      );

      setIncomingRequests((current) =>
        current.map((request) =>
          request.id === requestId
            ? { ...request, messages: [...request.messages, newMessage] }
            : request
        )
      );

      return null;
    } catch (error) {
      console.error("Unexpected message submission error:", error);
      return "Something went wrong while sending your message.";
    }
  }



  function handleConfirmHandover(requestId: string) {
    if (busyRequestId) return;
    setHandoverConfirmationRequestId(requestId);
  }

  async function confirmHandover() {
    if (!handoverConfirmationRequestId || busyRequestId) return;

    const requestId = handoverConfirmationRequestId;
    setHandoverConfirmationRequestId(null);
    setError("");
    setSuccess("");
    setBusyRequestId(requestId);

    try {
      const { error } = await supabase.rpc("confirm_cleat_handover", {
        p_reservation_id: requestId,
      });

      if (error) {
        console.error("Handover confirmation failed:", error);
        throw new Error(
          "We couldn't confirm the handover. The exchange may no longer be active. Please reload and try again."
        );
      }

      setSuccess("Your handover confirmation has been recorded.");
      await loadAccount();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Something went wrong while confirming the handover."
      );
    } finally {
      setBusyRequestId(null);
    }
  }

  async function handleCancelRequest(requestId: string) {
    if (busyRequestId) return;

    const confirmed = window.confirm(
      "Cancel this request?\n\nThe owner will no longer see it as a pending request. You can browse other available cleats instead."
    );

    if (!confirmed) return;

    setError("");
    setSuccess("");
    setBusyRequestId(requestId);

    try {
      const { error } = await supabase.rpc("cancel_own_cleat_request", {
        p_reservation_id: requestId,
      });

      if (error) {
        console.error("Cancel request failed:", error);
        throw new Error(
          "We couldn't cancel this request. It may no longer be pending. Please reload and try again."
        );
      }

      setSuccess("Your request has been cancelled.");
      await loadAccount();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Something went wrong while cancelling your request."
      );
    } finally {
      setBusyRequestId(null);
    }
  }

  async function handleCancelExchange(requestId: string) {
    if (busyRequestId) return;

    setCancelExchangeRequestId(requestId);
    return;
  }

  async function confirmCancelExchange() {
    if (!cancelExchangeRequestId || busyRequestId) return;

    const requestId = cancelExchangeRequestId;
    const personalMessage = cancellationMessage.trim();

    if (!personalMessage) return;

    setError("");
    setSuccess("");
    setBusyRequestId(requestId);

    try {
      const releaseResponse = await fetch("/api/text-safety", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "release", reservationId: requestId, message: personalMessage }),
      });
      const releaseResult = await releaseResponse.json().catch(() => ({}));

      if (!releaseResponse.ok) {
        console.error("Cancel exchange failed:", releaseResult.error);
        throw new Error(
          "We couldn't cancel this exchange. It may no longer be active. Please reload and try again."
        );
      }

      setSuccess("The exchange has been cancelled. The cleats are available again.");
      setCancelExchangeRequestId(null);
      setCancellationMessage("");
      await loadAccount();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Something went wrong while cancelling this exchange."
      );
    } finally {
      setBusyRequestId(null);
    }
  }
  function formatDate(value: string) {
    return new Date(value).toLocaleDateString("en-CA", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }

  function startEditing(listing: Listing) {
    if (!["available", "reserved"].includes(listing.status)) {
      return;
    }

    setError("");
    setSuccess("");
    setEditingId(listing.id);
    setEditMessage("");

    setEditForm({
      brand: listing.brand ?? "",
      size: listing.size,
      condition: listing.condition,
      notes: listing.notes ?? "",
      handoverMethods: [...listing.handover_methods],
    });

    setShowAdultConfirmation(false);
  }

  function cancelEditing() {
    setEditingId(null);
    setEditForm(null);
    setEditMessage("");
    setShowAdultConfirmation(false);
    setError("");
  }

  function toggleHandoverMethod(
    value: string,
    checked: boolean
  ) {
    setEditForm((current) => {
      if (!current) return current;

      return {
        ...current,
        handoverMethods: checked
          ? [...current.handoverMethods, value]
          : current.handoverMethods.filter(
              (method) => method !== value
            ),
      };
    });
  }

  async function handleSaveEdit(
    event: React.FormEvent<HTMLFormElement>,
    selectedPhoto: File | null
  ) {
    event.preventDefault();

    if (!editingId || !editForm || saving) {
      return;
    }

    const editingListing = listings.find(
      (listing) => listing.id === editingId
    );

    if (!editingListing) {
      setError("We couldn't find this listing. Please reload and try again.");
      return;
    }

    if (
      editingListing.status === "reserved" &&
      !editMessage.trim()
    ) {
      setError("Please explain the changes to the other participant.");
      return;
    }

    if (selectedPhoto && editingListing.status !== "available") {
      setError("Photos can only be changed on available listings.");
      return;
    }

    setError("");
    setSuccess("");

    if (!editForm.size.trim()) {
      setError("Please select a cleat size.");
      return;
    }

    if (!CONDITIONS.includes(editForm.condition)) {
      setError("Please select a valid cleat condition.");
      return;
    }

    if (editForm.notes.length > 250) {
      setError("Additional details must be 250 characters or fewer.");
      return;
    }

    if (editForm.handoverMethods.length === 0) {
      setError("Please select at least one handover method.");
      return;
    }

    setSaving(true);

    let newStoragePath: string | null = null;
    let newPhotoRecordCreated = false;

    try {
      // 1. Update listing details.
      const updateResponse = await fetch("/api/text-safety", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          operation: "listing-update",
          listingId: editingId,
          brand: editForm.brand.trim() || null,
          size: editForm.size,
          condition: editForm.condition,
          notes: editForm.notes.trim() || null,
          message: editMessage.trim() || null,
          handoverMethods: editForm.handoverMethods,
        }),
      });
      const updateResult = await updateResponse.json().catch(() => ({}));

      if (!updateResponse.ok) {
        console.error("Listing update failed:", updateResult.error);
        throw new Error(
          "We couldn't update this listing. It may no longer be available for editing. Please try again."
        );
      }

      // 2. Replace photo, if a new one was selected.
      if (selectedPhoto) {
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();

        if (userError || !user) {
          throw new Error("We couldn't verify your account. Please sign in again.");
        }

        // The trusted endpoint moderates, normalizes and stores the new photo,
        // and creates its approved listing_photos record.
        const photoForm = new FormData();
        photoForm.append("listingId", editingId);
        photoForm.append("photo", selectedPhoto);

        const photoResponse = await fetch("/api/listing-photos", {
          method: "POST",
          body: photoForm,
        });
        const photoResult = await photoResponse.json().catch(() => ({}));

        if (!photoResponse.ok || typeof photoResult.storagePath !== "string") {
          throw new Error(
            typeof photoResult.error === "string"
              ? photoResult.error
              : "We couldn't safely process this photo. Your existing photo is unchanged."
          );
        }

        newStoragePath = photoResult.storagePath;

        newPhotoRecordCreated = true;

        // Remove the old database record only after the new one exists.
        if (editingListing.photoPath) {
          const { error: deleteRecordError } = await supabase
            .from("listing_photos")
            .delete()
            .eq("listing_id", editingId)
            .eq("storage_path", editingListing.photoPath);

          if (deleteRecordError) {
            console.error("Old photo record deletion failed:", deleteRecordError);

            // Roll back the new database record.
            const { error: rollbackRecordError } = await supabase
              .from("listing_photos")
              .delete()
              .eq("listing_id", editingId)
              .eq("storage_path", newStoragePath);

            if (rollbackRecordError) {
              console.error("New photo record rollback failed:", rollbackRecordError);
            } else {
              newPhotoRecordCreated = false;
            }

            // Remove the newly uploaded Storage object.
            if (newStoragePath) {
              const { error: rollbackStorageError } = await supabase.storage
                .from("cleat-photos")
                .remove([newStoragePath]);

              if (rollbackStorageError) {
                console.error("New photo Storage rollback failed:", rollbackStorageError);
              }
            }

            newStoragePath = null;

            throw new Error(
              "We couldn't complete the photo replacement. Your existing photo record has been preserved."
            );
          }

          // The database now references the new photo.
          // Remove the old Storage object.
          const { error: oldStorageDeleteError } = await supabase.storage
            .from("cleat-photos")
            .remove([editingListing.photoPath]);

          if (oldStorageDeleteError) {
            console.error(
              "Old photo Storage cleanup failed:",
              oldStorageDeleteError
            );
          }
        }
      }

      // 3. Update the local listing data.
      setListings((current) =>
        current.map((listing) =>
          listing.id === editingId
            ? {
                ...listing,
                brand: editForm.brand.trim() || null,
                size: editForm.size,
                condition: editForm.condition,
                notes: editForm.notes.trim() || null,
                handover_methods: [...editForm.handoverMethods],
                ...(newStoragePath
                  ? { photoPath: newStoragePath }
                  : {}),
              }
            : listing
        )
      );

      await loadAccount();

      setEditingId(null);
      setEditForm(null);
      setEditMessage("");
      setShowAdultConfirmation(false);

      setSuccess("Your listing has been updated.");
    } catch (error) {
      console.error("Listing save failed:", error);

      setError(
        error instanceof Error
          ? error.message
          : "Something went wrong while updating your listing."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleWithdraw() {
    if (!listingToWithdraw || withdrawing) return;

    if (
      listingToWithdraw.status === "reserved" &&
      !withdrawMessage.trim()
    ) {
      setError("Please explain why you're withdrawing these cleats.");
      return;
    }

    setError("");
    setSuccess("");
    setWithdrawing(true);

    try {
      const withdrawResponse = await fetch("/api/text-safety", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "withdraw", listingId: listingToWithdraw.id, message: withdrawMessage.trim() || null }),
      });
      const withdrawResult = await withdrawResponse.json().catch(() => ({}));

      if (!withdrawResponse.ok) {
        console.error("Listing withdrawal failed:", withdrawResult.error);
        throw new Error(
          "We couldn't withdraw this listing. Please try again."
        );
      }

      setListings((current) =>
        current.map((listing) =>
          listing.id === listingToWithdraw.id
            ? { ...listing, status: "withdrawn" }
            : listing
        )
      );

      await loadAccount();

      setListingToWithdraw(null);
      setWithdrawMessage("");
      setSuccess("Your listing has been withdrawn.");
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Something went wrong while withdrawing your listing."
      );
    } finally {
      setWithdrawing(false);
    }
  }

  if (loading) {
    return (
      <>
        <SiteHeader />
        <main className="min-h-screen bg-[#f4f8fc] p-8 text-[#142642]">
          <div role="status" className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-[#142642]"
            />
            Loading your account…
          </div>
        </main>
      </>
    );
  }

  return (
    <>
      <SiteHeader />
      <main className="min-h-screen bg-[#f4f8fc] px-5 py-10 text-[#142642] sm:px-8">
        <div className="mx-auto max-w-4xl">
          <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-extrabold">My account</h1>
            <p className="mt-2 text-slate-600">{email}</p>
          </div>

          <button
            type="button"
            onClick={() => setSignOutConfirmOpen(true)}
            className="rounded-full border border-blue-200 bg-white px-5 py-3 text-sm font-bold hover:bg-blue-50"
          >
            Sign out
          </button>
        </div>

        <SignOutConfirmDialog
          open={signOutConfirmOpen}
          onClose={() => setSignOutConfirmOpen(false)}
        />

        {profile && (
          <section className="mt-8 rounded-2xl border border-blue-100 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-extrabold">My profile</h2>

              <a
                href="/profile?next=%2Faccount"
                className="rounded-full border border-blue-200 px-4 py-2 text-sm font-bold text-[#2864c5] hover:bg-blue-50"
              >
                Edit profile
              </a>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              {pendingEmail && (
                <div
                  role="status"
                  className="sm:col-span-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-900"
                >
                  <p className="font-bold">Email change pending</p>
                  <p className="mt-1">
                    Your requested new email address is <strong>{pendingEmail}</strong>.
                    Please confirm the change using the links sent to both your current
                    and new email addresses. You can confirm them in either order.
                    Your email address will be updated after both confirmations are completed.
                  </p>
                </div>
              )}

              <div>
                <p className="text-xs font-semibold uppercase text-slate-500">
                  First name
                </p>
                <p className="mt-1 font-semibold">{profile.first_name}</p>
              </div>

              <div>
                <p className="text-xs font-semibold uppercase text-slate-500">
                  Last name
                </p>
                <p className="mt-1 font-semibold">{profile.last_name || "Recommended"}</p>
              </div>

              <div>
                <p className="text-xs font-semibold uppercase text-slate-500">
                  Email address
                </p>
                <p className="mt-1 font-semibold">{email}</p>
              </div>

              <div>
                <p className="text-xs font-semibold uppercase text-slate-500">
                  Phone
                </p>
                <p
                  className={
                    profile.phone
                      ? "mt-1 font-semibold"
                      : "mt-1 text-xs font-normal text-slate-400"
                  }
                >
                  {profile.phone
                    ? `(${profile.phone.slice(0, 3)}) ${profile.phone.slice(3, 6)}-${profile.phone.slice(6)}`
                    : "Recommended to add"}
                </p>
              </div>
            </div>
          </section>
        )}

        <section className="mt-8 rounded-2xl border border-red-200 bg-white p-6">
          <h2 className="text-xl font-extrabold text-red-800">Delete account</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Permanently delete your account and personal details. Your messages will
            show as &quot;Message removed&quot;, and past exchanges stay, without your profile
            details. This can&apos;t be undone. <Link href="/privacy-policy" className="font-semibold text-blue-700 underline hover:text-blue-800">Privacy Policy</Link>
          </p>
          {!showDeleteAccount ? (
            <button
              type="button"
              onClick={() => {
                setDeleteAccountError("");
                setShowDeleteAccount(true);
              }}
              className="mt-5 rounded-full border border-red-300 px-5 py-2.5 text-sm font-bold text-red-700 hover:bg-red-50"
            >
              Delete my account
            </button>
          ) : (
            <div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4">
              <p className="text-sm font-semibold text-red-900">
                This action is permanent. To confirm, type DELETE below.
              </p>
              <label htmlFor="delete-account-confirmation" className="mt-4 block text-sm font-bold text-slate-700">
                Confirmation
              </label>
              <input
                id="delete-account-confirmation"
                value={deleteConfirmation}
                onChange={(event) => setDeleteConfirmation(event.target.value)}
                autoComplete="off"
                className="mt-2 w-full rounded-lg border border-red-200 bg-white px-3 py-2 text-sm outline-none focus:border-red-500"
              />
              {deleteAccountError && (
                <p role="alert" className="mt-3 text-sm font-medium text-red-800">
                  {deleteAccountError}
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => void handleDeleteAccount()}
                  disabled={!isDeleteConfirmationValid || deletingAccount}
                  className="rounded-full bg-red-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {deletingAccount ? "Deleting account…" : "Permanently delete account"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowDeleteAccount(false);
                    setDeleteConfirmation("");
                    setDeleteAccountError("");
                  }}
                  disabled={deletingAccount}
                  className="rounded-full border border-slate-300 bg-white px-5 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </section>

        {error && (
          <div
            role="alert"
            className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
          >
            {error}
            <button
              type="button"
              onClick={() => void loadAccount()}
              className="ml-2 font-bold underline"
            >
              Reload account
            </button>
          </div>
        )}

        {success && (
          <div
            role="status"
            className="mt-6 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800"
          >
            {success}
          </div>
        )}

        <section className="mt-10">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-2xl font-extrabold">My listings</h2>

            <a
              href="/offer"
              className="rounded-full bg-[#2864c5] px-4 py-2 text-sm font-bold text-white hover:bg-[#1f52a5]"
            >
              + Offer cleats
            </a>
          </div>

          {listings.filter((listing) =>
            ["available", "reserved", "draft"].includes(listing.status)
          ).length === 0 ? (
            <div className="mt-4 rounded-2xl border border-blue-100 bg-white p-6">
              <p className="font-bold">
                You haven&apos;t offered any cleats yet.
              </p>
              <p className="mt-2 text-sm text-slate-600">
                Give a pair another game by offering it to the community.
              </p>
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {listings
                .filter((listing) =>
                  ["available", "reserved", "draft"].includes(listing.status)
                )
                .map((listing) => (
                  <article
                    key={listing.id}
                    className="rounded-2xl border border-blue-100 bg-white p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="font-extrabold">
                          {listing.brand || "Soccer cleats"}
                        </h3>

                        <p className="mt-1 text-sm text-slate-600">
                          Size {listing.size} · {listing.condition}
                        </p>

                        <p className="mt-1 text-xs text-slate-500">
                          Listed {formatDate(listing.created_at)}
                        </p>
                      </div>
                      <StatusBadge status={listing.status} />
                    </div>

                    {["available", "reserved"].includes(listing.status) &&
                      editingId !== listing.id && (
                        <div className="mt-4 flex flex-wrap gap-3">
                          {!(
                            listing.status === "reserved" &&
                            incomingRequests.some(
                              (request) =>
                                request.listing_id === listing.id &&
                                request.status === "accepted" &&
                                (request.owner_confirmed_at !== null ||
                                  request.requester_confirmed_at !== null)
                            )
                          ) && (
                            <button
                              type="button"
                              onClick={() => startEditing(listing)}
                              className="rounded-full border border-blue-200 px-4 py-2 text-sm font-bold text-[#2864c5] hover:bg-blue-50"
                            >
                              Edit listing
                            </button>
                          )}

                          {["available", "reserved"].includes(listing.status) &&
                            !(
                              listing.status === "reserved" &&
                              incomingRequests.some(
                                (request) =>
                                  request.listing_id === listing.id &&
                                  request.status === "accepted" &&
                                  (request.owner_confirmed_at !== null ||
                                    request.requester_confirmed_at !== null)
                              )
                            ) && (
                            <button
                              type="button"
                              onClick={() => {
                                setWithdrawMessage("");
                                setError("");
                                setSuccess("");
                                setListingToWithdraw(listing);
                              }}
                              className="rounded-full border border-red-200 px-4 py-2 text-sm font-bold text-red-700 hover:bg-red-50"
                            >
                              Withdraw listing
                            </button>
                          )}
                        </div>
                      )}

                    {listing.status === "reserved" && (
                      <p className="mt-3 text-sm text-slate-600">
                        This listing has an active reservation.
                      </p>
                    )}

                    {editingId === listing.id && editForm && (
                      <ListingEditForm
                        values={editForm}
                        listingStatus={listing.status}
                        currentPhotoUrl={listing.photoUrl}
                        editMessage={editMessage}
                        saving={saving}
                        showAdultConfirmation={showAdultConfirmation}
                        onChange={(field, value) => {
                          setEditForm((current) => {
                            if (!current) return current;

                            return {
                              ...current,
                              [field]: value,
                            };
                          });
                        }}
                        onEditMessageChange={setEditMessage}
                        onAdultConfirmationChange={setShowAdultConfirmation}
                        onSave={handleSaveEdit}
                        onCancel={cancelEditing}
                      />
                    )}
                  </article>
                ))}
            </div>
          )}

          {listings.some((listing) =>
            ["withdrawn", "completed"].includes(listing.status)
          ) && (
            <details className="mt-4">
              <summary className="cursor-pointer rounded-xl border border-blue-100 bg-white p-4 font-bold text-slate-600 hover:bg-blue-50">
                Past listings (
                {
                  listings.filter((listing) =>
                    ["withdrawn", "completed"].includes(listing.status)
                  ).length
                }
                )
              </summary>

              <div className="mt-3 space-y-3">
                {listings
                  .filter((listing) =>
                    ["withdrawn", "completed"].includes(listing.status)
                  )
                  .map((listing) => (
                    <article
                      key={listing.id}
                      className="rounded-2xl border border-blue-100 bg-white p-5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h3 className="font-extrabold">
                            {listing.brand || "Soccer cleats"}
                          </h3>

                          <p className="mt-1 text-sm text-slate-600">
                            Size {listing.size} · {listing.condition}
                          </p>

                          <p className="mt-1 text-xs text-slate-500">
                            Listed {formatDate(listing.created_at)}
                          </p>
                        </div>
                        <StatusBadge status={listing.status} />
                      </div>

                      <p className="mt-3 text-sm text-slate-600">
                        {listing.status === "completed"
                          ? "This exchange has been completed. The listing is read-only."
                          : "This listing has been withdrawn and is no longer available."}
                      </p>
                    </article>
                  ))}
              </div>
            </details>
          )}
        </section>
        
        {handoverConfirmationRequestId && (
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-[#081a3d]/60 px-4 py-6"
            role="dialog"
            aria-modal="true"
            aria-labelledby="handover-confirmation-title"
            aria-describedby="handover-confirmation-description"
          >
            <div className="w-full max-w-md rounded-2xl border border-blue-100 bg-white p-6 shadow-2xl sm:p-7">
              <div
                className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-2xl text-[#2864c5]"
                aria-hidden="true"
              >
                ✓
              </div>

              <h2
                id="handover-confirmation-title"
                className="text-xl font-extrabold text-[#142642] sm:text-2xl"
              >
                Confirm handover
              </h2>

              <div
                id="handover-confirmation-description"
                className="mt-3 space-y-3 text-sm leading-6 text-slate-600 sm:text-base"
              >
                <p>
                  Please confirm only if the cleats have physically been handed
                  over to the other participant.
                </p>
                <p>
                  The first confirmation can&apos;t be undone, and if the other
                  family doesn&apos;t confirm, the exchange completes
                  automatically after 72 hours.
                </p>
              </div>

              <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setHandoverConfirmationRequestId(null)}
                  className="rounded-full border border-slate-300 px-5 py-3 text-sm font-bold text-slate-700 transition hover:bg-slate-50"
                >
                  Go back
                </button>
                <button
                  type="button"
                  onClick={() => void confirmHandover()}
                  disabled={busyRequestId !== null}
                  className="rounded-full bg-[#2864c5] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#1f52a5] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Confirm handover
                </button>
              </div>
            </div>
          </div>
        )}

        {safetyNoticeRequestId && (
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
                  onClick={() => setSafetyNoticeRequestId(null)}
                  className="rounded-full border border-slate-300 px-5 py-3 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  onClick={confirmSafetyNotice}
                  disabled={busyRequestId !== null}
                  className="rounded-full bg-blue-700 px-5 py-3 font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  Read and Agree
                </button>
              </div>
            </div>
          </div>
        )}

        <IncomingRequests
          requests={incomingRequests}
          currentUserId={currentUserId ?? ""}
          busyRequestId={busyRequestId}
          onAccept={handleAcceptRequest}
          onDecline={handleDeclineRequest}
          onCancelExchange={handleCancelExchange}
          onConfirmHandover={handleConfirmHandover}
          onSendMessage={handleSendMessage}
          requesterNames={Object.fromEntries(
            incomingRequests.map((request) => [
              request.id,
              getOtherParticipantName(request.id),
            ])
          )}
          requesterIds={Object.fromEntries(
            incomingRequests.map((request) => [
              request.id,
              conversationParticipants[request.id]?.user_id ?? "",
            ] as const)
          )}
          unreadMessageIds={Object.fromEntries(
            incomingRequests.map((request) => [
              request.id,
              getRequestUnreadMessageIds(
                request,
                request.owner_last_read_at
              ),
            ])
          )}
          hasUnreadPastRequests={incomingRequests.some(
            (request) =>
              !["pending", "accepted"].includes(request.status) &&
              getRequestUnreadMessageIds(
                request,
                request.owner_last_read_at
              ).length > 0
          )}
          onMessageClick={(requestId, messageId) =>
            handleMessageClick(requestId, messageId, "Owner")
          }
        />


      {listingToWithdraw && (
        <WithdrawListingDialog
          listing={listingToWithdraw}
          message={withdrawMessage}
          withdrawing={withdrawing}
          onMessageChange={setWithdrawMessage}
          onConfirm={() => void handleWithdraw()}
          onCancel={() => {
            setListingToWithdraw(null);
            setWithdrawMessage("");
          }}
        />
      )}

        <section className="mt-12">
          <h2 className="text-2xl font-extrabold">My requests</h2>

          {requests.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-blue-100 bg-white p-6">
              <p className="font-bold">
                You haven&apos;t requested any cleats yet.
              </p>

              <p className="mt-2 text-sm text-slate-600">
                Browse available pairs and request the ones that fit.
              </p>

              <Link
                href="/#browse"
                className="mt-4 inline-block font-bold text-[#2864c5] underline"
              >
                Browse cleats
              </Link>
            </div>
          ) : (
            <>
              {requests.filter((request) =>
                ["pending", "accepted"].includes(request.status)
              ).length > 0 && (
                <details
                  className="mt-4"
                  open={activeMyRequestsOpen}
                  onToggle={(event) =>
                    setActiveMyRequestsOpen(event.currentTarget.open)
                  }
                >
                  <summary className="mb-3 flex cursor-pointer items-center gap-2 text-lg font-bold">
                    <span>
                      Active My requests (
                      {
                        requests.filter((request) =>
                          ["pending", "accepted"].includes(request.status)
                        ).length
                      }
                      )
                    </span>
                    {!activeMyRequestsOpen && requests.some(
                      (request) =>
                        ["pending", "accepted"].includes(request.status) &&
                        getRequestUnreadMessageIds(
                          request,
                          request.requester_last_read_at
                        ).length > 0
                    ) && (
                      <span
                        aria-label="Unread messages in active my requests"
                        title="Unread messages in active my requests"
                        className="h-2.5 w-2.5 shrink-0 rounded-full bg-orange-500"
                      />
                    )}
                  </summary>

                  <div className="space-y-3">
                    {requests
                      .filter((request) =>
                        ["pending", "accepted"].includes(request.status)
                      )
                      .sort(
                        (a, b) =>
                          new Date(b.created_at).getTime() -
                          new Date(a.created_at).getTime()
                      )
                      .map((request) => {
                        const requesterConfirmed =
                          request.requester_confirmed_at !== null;

                        const ownerConfirmed =
                          request.owner_confirmed_at !== null;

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
                          Date.now() >= deadline.getTime();

                        return (
                          <article
                            key={request.id}
                            className="rounded-2xl border border-blue-100 bg-white p-5"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div>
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

                            {request.status === "pending" && (
                              <div className="mt-4">
                                <button
                                  type="button"
                                  disabled={busyRequestId === request.id}
                                  onClick={() =>
                                    handleCancelRequest(request.id)
                                  }
                                  className="rounded-full border border-red-200 px-4 py-2 text-sm font-bold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                  {busyRequestId === request.id
                                    ? "Cancelling…"
                                    : "Cancel request"}
                                </button>
                              </div>
                            )}

                            {request.status === "accepted" && (
                              <div className="mt-4 border-t border-blue-100 pt-4">
                                <h4 className="font-bold text-slate-800">
                                  Handover confirmation
                                </h4>

                                {!firstConfirmation && (
                                  <p className="mt-2 text-sm text-slate-600">
                                    Once you have received the cleats,
                                    confirm the exchange here.
                                  </p>
                                )}

                                {requesterConfirmed && (
                                  <p className="mt-2 text-sm text-green-800">
                                    You confirmed the handover. Awaiting
                                    the owner&apos;s confirmation.
                                  </p>
                                )}

                                {!requesterConfirmed && ownerConfirmed && (
                                  <p className="mt-2 text-sm text-blue-800">
                                    The owner has confirmed the handover.
                                    Please confirm it as well.
                                  </p>
                                )}

                                {firstConfirmation && deadline && (
                                  <div className="mt-3 rounded-xl bg-slate-50 p-3">
                                    <p className="text-sm text-slate-700">
                                      First confirmation:{" "}
                                      {new Date(
                                        firstConfirmation
                                      ).toLocaleString("en-CA", {
                                        year: "numeric",
                                        month: "short",
                                        day: "numeric",
                                        hour: "numeric",
                                        minute: "2-digit",
                                      })}
                                    </p>

                                    {deadlinePassed ? (
                                      <p className="mt-1 text-sm font-bold text-amber-800">
                                        Completion is due. The exchange
                                        will be completed automatically.
                                      </p>
                                    ) : (
                                      <p className="mt-1 text-sm text-slate-600">
                                        Automatic completion after:{" "}
                                        {deadline.toLocaleString("en-CA", {
                                          year: "numeric",
                                          month: "short",
                                          day: "numeric",
                                          hour: "numeric",
                                          minute: "2-digit",
                                        })}
                                      </p>
                                    )}
                                  </div>
                                )}

                                {!requesterConfirmed && !deadlinePassed && (
                                  <button
                                    type="button"
                                    disabled={busyRequestId === request.id}
                                    onClick={() =>
                                      handleConfirmHandover(request.id)
                                    }
                                    className="mt-3 rounded-full bg-[#2864c5] px-5 py-2 text-sm font-bold text-white hover:bg-[#1f52a5] disabled:cursor-not-allowed disabled:opacity-60"
                                  >
                                    {busyRequestId === request.id
                                      ? "Processing…"
                                      : "Confirm handover"}
                                  </button>
                                )}

                                {requesterConfirmed &&
                                  !ownerConfirmed &&
                                  !deadlinePassed && (
                                    <p className="mt-3 text-sm text-slate-500">
                                      No further action is needed from you.
                                      The exchange will be completed when
                                      the owner confirms or automatically
                                      after 72 hours.
                                    </p>
                                  )}

                                {!firstConfirmation && (
                                  <div className="mt-4">
                                    <button
                                      type="button"
                                      disabled={busyRequestId === request.id}
                                      onClick={() => handleCancelExchange(request.id)}
                                      className="rounded-full border border-red-200 px-4 py-2 text-sm font-bold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                      {busyRequestId === request.id
                                        ? "Processing…"
                                        : "Cancel exchange"}
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}

                            <RequestMessages
                              messages={request.messages}
                              currentUserId={currentUserId ?? ""}
                              viewerRole="Requester"
                              requestId={request.id}
                              otherParticipantId={conversationParticipants[request.id]?.user_id}
                              requesterName={getOwnParticipantName()}
                              ownerName={getOtherParticipantName(request.id)}
                              unreadMessageIds={getRequestUnreadMessageIds(
                                request,
                                request.requester_last_read_at
                              )}
                              onMessageClick={(messageId) =>
                                void handleMessageClick(request.id, messageId, "Requester")
                              }
                            />

                            {(["pending", "accepted"].includes(request.status)) && (
                              <div className="mt-4 border-t border-blue-100 pt-4">
                                <label
                                  htmlFor={`request-message-${request.id}`}
                                  className="block text-sm font-bold text-slate-700"
                                >
                                  Your message
                                </label>
                                <textarea
                                  id={`request-message-${request.id}`}
                                  value={requestMessageDrafts[request.id] ?? ""}
                                  onChange={(event) => {
                                    setRequestMessageDrafts((current) => ({
                                      ...current,
                                      [request.id]: event.target.value,
                                    }));
                                    setRequestMessageErrors((current) => ({
                                      ...current,
                                      [request.id]: "",
                                    }));
                                  }}
                                  maxLength={500}
                                  rows={3}
                                  placeholder="Write a message to the owner..."
                                  disabled={sendingRequestMessageId === request.id}
                                  className="mt-2 w-full rounded-xl border border-slate-300 p-3 text-sm outline-none focus:border-[#2864c5] disabled:bg-slate-50"
                                  aria-describedby={`request-message-help-${request.id}`}
                                />
                                <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
                                  <p id={`request-message-help-${request.id}`} className="text-xs text-slate-500">
                                    {(requestMessageDrafts[request.id] ?? "").length}/500 characters
                                  </p>
                                  <button
                                    type="button"
                                    disabled={
                                      sendingRequestMessageId === request.id ||
                                      !(requestMessageDrafts[request.id] ?? "").trim() ||
                                      (requestMessageDrafts[request.id] ?? "").trim().length > 500
                                    }
                                    onClick={async () => {
                                      const message = (requestMessageDrafts[request.id] ?? "").trim();
                                      if (!message) return;
                                      setSendingRequestMessageId(request.id);
                                      setRequestMessageErrors((current) => ({ ...current, [request.id]: "" }));
                                      const sendError = await handleSendMessage(request.id, message);
                                      if (sendError) {
                                        setRequestMessageErrors((current) => ({ ...current, [request.id]: sendError }));
                                      } else {
                                        setRequestMessageDrafts((current) => ({ ...current, [request.id]: "" }));
                                      }
                                      setSendingRequestMessageId(null);
                                    }}
                                    className="rounded-full bg-[#2864c5] px-5 py-2 text-sm font-bold text-white hover:bg-[#1f52a5] disabled:cursor-not-allowed disabled:opacity-60"
                                  >
                                    {sendingRequestMessageId === request.id ? "Sending…" : "Send message"}
                                  </button>
                                </div>
                                {requestMessageErrors[request.id] && (
                                  <p role="alert" className="mt-2 text-sm text-red-600">
                                    {requestMessageErrors[request.id]}
                                  </p>
                                )}
                              </div>
                            )}

                            {!(["pending", "accepted"].includes(request.status)) && (
                              <p className="mt-4 border-t border-blue-100 pt-4 text-sm text-slate-500">
                                This conversation is read-only.
                              </p>
                            )}
                          </article>
                        );
                      })}
                  </div>
                </details>
              )}

              {requests.filter(
                (request) =>
                  !["pending", "accepted"].includes(request.status)
              ).length > 0 && (
                <details
                  className="mt-5"
                  open={pastMyRequestsOpen}
                  onToggle={(event) =>
                    setPastMyRequestsOpen(event.currentTarget.open)
                  }
                >
                  <summary className="flex cursor-pointer items-center gap-2 rounded-xl border border-blue-100 bg-white p-4 font-bold text-slate-600 hover:bg-blue-50">
                    <span>
                      Past My requests (
                      {
                        requests.filter(
                          (request) =>
                            !["pending", "accepted"].includes(request.status)
                        ).length
                      }
                      )
                    </span>
                    {!pastMyRequestsOpen && requests.some(
                      (request) =>
                        !["pending", "accepted"].includes(request.status) &&
                        getRequestUnreadMessageIds(
                          request,
                          request.requester_last_read_at
                        ).length > 0
                    ) && (
                      <span
                        aria-label="Unread messages in past requests"
                        title="Unread messages in past requests"
                        className="h-2.5 w-2.5 shrink-0 rounded-full bg-orange-500"
                      />
                    )}
                  </summary>

                  <div className="mt-3 space-y-3">
                    {requests
                      .filter(
                        (request) =>
                          !["pending", "accepted"].includes(request.status)
                      )
                      .sort(
                        (a, b) =>
                          new Date(b.created_at).getTime() -
                          new Date(a.created_at).getTime()
                      )
                      .map((request) => (
                        <article
                          key={request.id}
                          className="rounded-2xl border border-blue-100 bg-white p-5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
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
                            currentUserId={currentUserId ?? ""}
                            viewerRole="Requester"
                            requestId={request.id}
                            otherParticipantId={conversationParticipants[request.id]?.user_id}
                            requesterName={getOwnParticipantName()}
                            ownerName={getOtherParticipantName(request.id)}
                            unreadMessageIds={getUnreadMessageIds(
                              request.messages,
                              request.requester_last_read_at
                            )}
                            onMessageClick={(messageId) =>
                              void handleMessageClick(request.id, messageId, "Requester")
                            }
                          />
                        </article>
                      ))}
                  </div>
                </details>
              )}
            </>
          )}
        </section>
        {cancelExchangeRequestId && (
          <CancelExchangeDialog
            message={cancellationMessage}
            busy={busyRequestId === cancelExchangeRequestId}
            onMessageChange={setCancellationMessage}
            onConfirm={() => void confirmCancelExchange()}
            onCancel={() => {
              setCancelExchangeRequestId(null);
              setCancellationMessage("");
            }}
          />
        )}
        </div>
      </main>
    </>
  );
}
