"use client";

import { Suspense, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import SignOutConfirmDialog, { SIGNED_OUT_FLAG } from "@/components/SignOutConfirmDialog";

// Survives React's development double-run of effects, so the flag can be
// cleared on first read and the message still appears exactly once.
let signedOutNoticePending: string | null = null;
const ACCOUNT_DELETED_FLAG = "help2play_account_deleted";

function SiteHeaderContent() {
  const pathname = usePathname();
  const router = useRouter();
  const isOfferPage = pathname === "/offer";

  const [userId, setUserId] = useState<string | null>(null);
  const [hasUnreadMessages, setHasUnreadMessages] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteWelcomeOpen, setInviteWelcomeOpen] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);
  const [signedOutNotice, setSignedOutNotice] = useState<string | null>(null);
  const [invitationCodeRecord, setInvitationCodeRecord] = useState<{
    userId: string;
    code: string | null;
  } | null>(null);

  useEffect(() => {
    let mounted = true;

    supabase.auth.getUser().then(({ data }) => {
      if (mounted) setUserId(data.user?.id ?? null);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const nextUserId = session?.user?.id ?? null;
      if (!nextUserId) setHasUnreadMessages(false);
      setUserId(nextUserId);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    // Shown once after a confirmed sign-out: the flag is removed as soon as
    // it is read, so the message cannot appear again on a later page.
    try {
      if (window.sessionStorage.getItem(ACCOUNT_DELETED_FLAG) === "1") {
        window.sessionStorage.removeItem(ACCOUNT_DELETED_FLAG);
        window.sessionStorage.removeItem(SIGNED_OUT_FLAG);
        signedOutNoticePending = "Your account has been deleted.";
      } else if (window.sessionStorage.getItem(SIGNED_OUT_FLAG) === "1") {
        window.sessionStorage.removeItem(SIGNED_OUT_FLAG);
        signedOutNoticePending = "You successfully signed out from your account.";
      }
    } catch {
      // Storage unavailable: no message to show.
    }

    if (!signedOutNoticePending) return;

    const notice = signedOutNoticePending;
    const showTimer = window.setTimeout(() => {
      signedOutNoticePending = null;
      setSignedOutNotice(notice);
    }, 0);
    const hideTimer = window.setTimeout(() => setSignedOutNotice(null), 4500);
    return () => {
      window.clearTimeout(showTimer);
      window.clearTimeout(hideTimer);
    };
  }, []);

  useEffect(() => {
    if (!userId) return;

    const currentUserId = userId;
    let active = true;

    async function loadInvitationCode() {
      const { data, error } = await supabase
        .from("user_invitation_codes")
        .select("code")
        .eq("user_id", currentUserId)
        .maybeSingle();

      if (error) {
        console.error("Could not load personal invitation code:", error);
        return;
      }

      if (active) {
        setInvitationCodeRecord({
          userId: currentUserId,
          code: data?.code ?? null,
        });
      }
    }

    void loadInvitationCode();

    return () => {
      active = false;
    };
  }, [userId]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("invite") !== "1") return;

    const visitKey = "help2play_invitation_welcome_shown";
    if (window.sessionStorage.getItem(visitKey) !== "1") {
      window.sessionStorage.setItem(visitKey, "1");
      window.setTimeout(() => setInviteWelcomeOpen(true), 0);
    }

    params.delete("invite");
    const query = params.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`
    );
  }, []);

  useEffect(() => {
    if (!inviteOpen && !inviteWelcomeOpen) return;

    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setInviteOpen(false);
        setInviteWelcomeOpen(false);
      }
    }

    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [inviteOpen, inviteWelcomeOpen]);

  useEffect(() => {
    if (!userId) return;

    let active = true;

    async function loadUnreadMessages() {
      const [requesterResult, ownerResult] = await Promise.all([
        supabase
          .from("cleat_reservations")
          .select("id, status, requester_last_read_at")
          .eq("requester_id", userId),

        supabase
          .from("cleat_reservations")
          .select(`
            id,
            status,
            owner_last_read_at,
            listing:cleat_listings!inner (
              owner_id
            )
          `)
          .eq("listing.owner_id", userId),
      ]);

      if (requesterResult.error || ownerResult.error) {
        console.error(
          "Could not load reservations for unread-message check:",
          requesterResult.error ?? ownerResult.error
        );
        return;
      }

      // Completed and cancelled conversations are read-only and should
      // no longer contribute to the global unread-message indicator.
      const inactiveStatuses = new Set(["completed", "cancelled"]);

      const reservations = [
        ...(requesterResult.data ?? [])
          .filter((reservation) => !inactiveStatuses.has(reservation.status))
          .map((reservation) => ({
            id: reservation.id,
            lastReadAt: reservation.requester_last_read_at,
          })),
        ...(ownerResult.data ?? [])
          .filter((reservation) => !inactiveStatuses.has(reservation.status))
          .map((reservation) => ({
            id: reservation.id,
            lastReadAt: reservation.owner_last_read_at,
          })),
      ];

      const reservationIds = [
        ...new Set(reservations.map((reservation) => reservation.id)),
      ];

      if (reservationIds.length === 0) {
        if (active) setHasUnreadMessages(false);
        return;
      }

      const { data: messages, error } = await supabase
        .from("cleat_messages")
        .select("id, reservation_id, sender_id, created_at")
        .in("reservation_id", reservationIds);

      if (error) {
        console.error("Could not load unread messages:", error);
        return;
      }

      const hasUnread = reservations.some((reservation) => {
        const lastReadTime = reservation.lastReadAt
          ? new Date(reservation.lastReadAt).getTime()
          : Number.NEGATIVE_INFINITY;

        return (messages ?? []).some((message) => {
          if (message.reservation_id !== reservation.id) return false;
          if (message.sender_id === userId) return false;

          return new Date(message.created_at).getTime() > lastReadTime;
        });
      });

      if (active) setHasUnreadMessages(hasUnread);
    }

    void loadUnreadMessages();

    const channel = supabase
      .channel(`homepage-unread-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "cleat_messages",
        },
        () => void loadUnreadMessages()
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "cleat_reservations",
        },
        () => void loadUnreadMessages()
      )
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  const signedIn = !!userId;
  const hasUnreadIndicator = signedIn && hasUnreadMessages;
  const personalInvitationCode =
    invitationCodeRecord?.userId === userId
      ? invitationCodeRecord.code
      : null;
  const inviteUrl = personalInvitationCode
    ? `https://www.help2play.ca/i/${personalInvitationCode}`
    : signedIn
      ? null
      : "https://www.help2play.ca";

  const accountLabel = signedIn ? "My Account" : "Sign in";
  const accountHref = signedIn ? "/account" : "/login";

  const secondaryActionLabel = isOfferPage ? "Home" : "Offer cleats";
  const secondaryActionHref = isOfferPage ? "/" : "/offer";

  function closeMenu() {
    setMenuOpen(false);
  }

  function openInvite() {
    setMenuOpen(false);
    setLinkCopied(false);
    setInviteOpen(true);
  }

  async function copyInviteLink() {
    if (!inviteUrl) return;

    try {
      await navigator.clipboard.writeText(inviteUrl);
      setLinkCopied(true);
    } catch (error) {
      console.error("Could not copy invitation link:", error);
    }
  }

  return (
    <header className="relative z-50 border-b border-slate-100 bg-white">
      <div className="mx-auto flex max-w-[1400px] items-center justify-between px-5 py-4 sm:px-8 lg:px-10">
        {/* Brand */}
        <Link href="/" className="flex items-center gap-3">
          <span className="whitespace-nowrap text-2xl font-black tracking-tight text-[#071a45] sm:text-3xl">
            help<span className="text-[#f5c400]">2</span>play
          </span>

          <span className="hidden border-l border-slate-300 pl-3 text-[11px] font-extrabold uppercase leading-tight tracking-wider text-[#071a45] sm:block">
            Community<br />Equipment Exchange
          </span>
        </Link>

        {/* Desktop navigation */}
        <nav className="hidden items-center gap-8 lg:flex">
          <Link
            href="/#browse"
            className="text-sm font-bold text-[#071a45] transition hover:text-[#e2ae00]"
          >
            Listings
          </Link>

          <Link
            href="/faq"
            className="rounded-full bg-[#f5c400] px-5 py-2.5 text-sm font-extrabold text-[#071a45] transition hover:bg-[#e8b900]"
          >
            FAQ
          </Link>

          <Link
            href="/contact"
            className="text-sm font-bold text-[#071a45] transition hover:text-[#e2ae00]"
          >
            Contact
          </Link>

          <button
            type="button"
            onClick={openInvite}
            className="text-sm font-bold text-[#071a45] transition hover:text-[#e2ae00]"
          >
            Invite
          </button>
        </nav>

        {/* Desktop account and offer actions */}
        <div className="hidden items-center gap-3 sm:flex">
          <Link
            href={accountHref}
            aria-label={
              hasUnreadIndicator
                ? "My Account, unread messages"
                : accountLabel
            }
            className="relative rounded-full border border-slate-200 px-4 py-3 text-sm font-bold text-[#071a45] transition hover:bg-slate-50"
          >
            {accountLabel}

            {hasUnreadIndicator && (
              <span
                aria-hidden="true"
                className="absolute -right-0.5 -top-0.5 h-3.5 w-3.5 rounded-full border-2 border-white bg-orange-500"
              />
            )}
          </Link>

          <Link
            href={secondaryActionHref}
            className="rounded-full border border-[#071a45] px-5 py-3 text-sm font-bold text-[#071a45] transition hover:bg-slate-50"
          >
            {secondaryActionLabel}
          </Link>

          {signedIn && (
            <button
              type="button"
              onClick={() => setSignOutConfirmOpen(true)}
              className="whitespace-nowrap rounded-full px-3 py-3 text-sm font-bold text-red-700 transition hover:bg-red-50 hover:text-red-900"
            >
              Sign out
            </button>
          )}
        </div>

        {/* Mobile menu button */}
        <button
          type="button"
          onClick={() => setMenuOpen(!menuOpen)}
          aria-label={
            menuOpen
              ? "Close navigation menu"
              : hasUnreadIndicator
                ? "Open navigation menu, unread messages"
                : "Open navigation menu"
          }
          aria-expanded={menuOpen}
          className="relative rounded-lg p-2 text-2xl text-[#071a45] lg:hidden"
        >
          {menuOpen ? "×" : "☰"}

          {hasUnreadIndicator && (
            <span
              aria-hidden="true"
              className="absolute right-0.5 top-0.5 h-3.5 w-3.5 rounded-full border-2 border-white bg-orange-500"
            />
          )}
        </button>
      </div>

      {inviteWelcomeOpen && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-[#071a45]/55 px-4 py-5"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setInviteWelcomeOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="invitation-welcome-title"
            className="relative w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl sm:p-7"
          >
            <button
              type="button"
              onClick={() => setInviteWelcomeOpen(false)}
              aria-label="Close welcome message"
              className="absolute right-3 top-3 rounded-lg p-2 text-xl font-bold text-[#071a45] transition hover:bg-slate-100"
            >
              ×
            </button>
            <h2
              id="invitation-welcome-title"
              className="px-5 font-black leading-snug text-[#071a45]"
            >
              <span className="block text-xl sm:text-2xl">Welcome!</span>
              <span className="mt-2 block text-base sm:text-lg">
                You&apos;ve been invited to Help2Play, where players help players.
              </span>
            </h2>
            <button
              type="button"
              onClick={() => {
                setInviteWelcomeOpen(false);
                router.push("/#browse");
              }}
              className="mt-5 w-full rounded-full bg-[#f5c400] px-5 py-3 font-extrabold text-[#071a45] transition hover:bg-[#e8b900]"
            >
              Browse cleats
            </button>
          </section>
        </div>
      )}

      {inviteOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-[#071a45]/55 px-4 py-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setInviteOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="invite-dialog-title"
            className="relative w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl sm:p-8"
          >
            <button
              type="button"
              onClick={() => setInviteOpen(false)}
              aria-label="Close invitation"
              className="absolute right-4 top-4 rounded-lg p-2 text-xl font-bold text-[#071a45] transition hover:bg-slate-100"
            >
              ×
            </button>

            <p className="mb-2 text-xs font-extrabold uppercase tracking-widest text-blue-600">
              Players help players
            </p>

            <h2
              id="invite-dialog-title"
              className="mb-3 pr-8 text-2xl font-black text-[#071a45] sm:text-3xl"
            >
              Help spread the word
            </h2>

            <p className="mb-6 leading-relaxed text-slate-700">
              Help2Play brings local soccer families together to pass on
              outgrown cleats, make equipment more accessible and keep young
              players in the game. Invite another family to join the community.
            </p>

            <div className="mb-5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <p className="break-all font-semibold text-[#071a45]">
                {inviteUrl ?? "Loading your personal invitation link..."}
              </p>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                onClick={copyInviteLink}
                disabled={!inviteUrl}
                className="flex-1 rounded-full bg-[#f5c400] px-5 py-3 font-extrabold text-[#071a45] transition hover:bg-[#e8b900] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {linkCopied ? "Link copied!" : "Copy link"}
              </button>
            </div>

            {linkCopied && (
              <p
                role="status"
                className="mt-3 text-sm font-semibold text-green-700"
              >
                The Help2Play link is ready to share.
              </p>
            )}
          </section>
        </div>
      )}

      {/* Mobile navigation */}
      {menuOpen && (
        <nav className="border-t border-slate-100 bg-white px-5 py-5 shadow-lg lg:hidden">
          <div className="flex flex-col items-start gap-5">
            {isOfferPage && (
              <Link
                href="/"
                onClick={closeMenu}
                className="font-bold text-[#071a45]"
              >
                Home
              </Link>
            )}

            <Link
              href="/#browse"
              onClick={closeMenu}
              className="font-bold text-[#071a45]"
            >
              Listings
            </Link>

            {!isOfferPage && (
              <Link
                href="/offer"
                onClick={closeMenu}
                className="font-bold text-[#071a45]"
              >
                Offer cleats
              </Link>
            )}

            <div className="h-px w-full bg-slate-100" />

            <Link
              href="/#how-it-works"
              onClick={closeMenu}
              className="font-bold text-[#071a45]"
            >
              How It Works
            </Link>
            
            <Link
              href="/faq"
              onClick={closeMenu}
              className="rounded-full bg-[#f5c400] px-4 py-2 font-extrabold text-[#071a45] transition hover:bg-[#e8b900]"
            >
              FAQ
            </Link>

            <Link
              href="/contact"
              onClick={closeMenu}
              className="font-bold text-[#071a45]"
            >
              Contact
            </Link>

            <div className="h-px w-full bg-slate-100" />

            <div className="grid w-full grid-cols-2 gap-3">
              <Link
                href={accountHref}
                onClick={closeMenu}
                aria-label={
                  hasUnreadIndicator
                    ? "My Account, unread messages"
                    : accountLabel
                }
                className="relative flex items-center justify-center rounded-full border border-slate-200 px-3 py-3 text-sm font-bold text-[#071a45] transition hover:bg-slate-50"
              >
                {accountLabel}

                {hasUnreadIndicator && (
                  <span
                    aria-hidden="true"
                    className="absolute right-1 top-1 h-3.5 w-3.5 rounded-full border-2 border-white bg-orange-500"
                  />
                )}
              </Link>

              <button
                type="button"
                onClick={openInvite}
                className="flex items-center justify-center rounded-full border border-slate-200 px-3 py-3 text-sm font-bold text-[#071a45] transition hover:bg-slate-50"
              >
                Invite
              </button>
            </div>

            {signedIn && (
              <>
                <div className="h-px w-full bg-slate-200" />

                <button
                  type="button"
                  onClick={() => setSignOutConfirmOpen(true)}
                  className="font-bold text-red-700 transition hover:text-red-900"
                >
                  Sign Out
                </button>
              </>
            )}
          </div>
        </nav>
      )}
      {signedOutNotice && (
        <div
          role="status"
          className="fixed left-1/2 top-20 -translate-x-1/2 w-max max-w-[calc(100vw-2rem)] z-[100] rounded-xl border border-emerald-200 bg-white px-5 py-3 text-sm font-semibold text-emerald-800 shadow-lg"
        >
          {signedOutNotice}
        </div>
      )}

      <SignOutConfirmDialog
        open={signOutConfirmOpen}
        onClose={() => setSignOutConfirmOpen(false)}
      />
    </header>
  );
}

export default function SiteHeader() {
  return (
    <Suspense fallback={null}>
      <SiteHeaderContent />
    </Suspense>
  );
}