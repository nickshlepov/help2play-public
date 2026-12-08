import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { sendEmail } from "@/lib/notifications";

export async function POST(request: Request) {
  try {
    // 1. Validate the request.
    const body = await request.json();
    const reservationId = body?.reservationId;

    if (
      typeof reservationId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        reservationId
      )
    ) {
      return NextResponse.json(
        { error: "Invalid reservation ID." },
        { status: 400 }
      );
    }

    // 2. Authenticate the current user.
    const cookieStore = await cookies();

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, options);
            });
          },
        },
      }
    );

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    // 3. Create a server-only administrative client.
    const admin = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_SECRET_KEY!,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    );

    // 4. Retrieve the reservation.
    const { data: reservation, error: reservationError } =
      await admin
        .from("cleat_reservations")
        .select(
          "id, listing_id, requester_id, status, requester_acceptance_notification_sent_at"
        )
        .eq("id", reservationId)
        .maybeSingle();

    if (reservationError) {
      console.error("Reservation lookup failed:", reservationError);

      return NextResponse.json(
        { error: "Reservation lookup failed." },
        { status: 500 }
      );
    }

    if (!reservation) {
      return NextResponse.json(
        { error: "Reservation not found." },
        { status: 404 }
      );
    }

    // 5. Only notify for accepted reservations.
    if (reservation.status !== "accepted") {
      return NextResponse.json(
        { error: "Reservation has not been accepted." },
        { status: 409 }
      );
    }

    // 6. Retrieve the listing owner.
    const { data: listing, error: listingError } = await admin
      .from("cleat_listings")
      .select("owner_id")
      .eq("id", reservation.listing_id)
      .maybeSingle();

    if (listingError) {
      console.error("Listing lookup failed:", listingError);

      return NextResponse.json(
        { error: "Listing lookup failed." },
        { status: 500 }
      );
    }

    if (!listing) {
      return NextResponse.json(
        { error: "Listing not found." },
        { status: 404 }
      );
    }

    // 7. Verify that the authenticated user owns the listing.
    if (listing.owner_id !== user.id) {
      return NextResponse.json(
        { error: "Not authorized." },
        { status: 403 }
      );
    }

    // 8. Prevent repeat notifications after successful delivery.
    if (reservation.requester_acceptance_notification_sent_at) {
      return NextResponse.json({
        success: true,
        alreadySent: true,
      });
    }

    // 9. Retrieve the requester's verified account email.
    const {
      data: { user: requester },
      error: requesterError,
    } = await admin.auth.admin.getUserById(reservation.requester_id);

    if (
      requesterError ||
      !requester ||
      !requester.email ||
      !requester.email_confirmed_at
    ) {
      return NextResponse.json(
        { error: "Requester email unavailable." },
        { status: 422 }
      );
    }

    // 10. Retrieve the requester's first name.
    const { data: requesterProfile } = await admin
      .from("parent_contacts")
      .select("first_name")
      .eq("user_id", reservation.requester_id)
      .maybeSingle();

    const firstName = requesterProfile?.first_name?.trim() || "there";

    // 11. Send the notification.
    await sendEmail({
      to: {
        email: requester.email,
        name: requesterProfile?.first_name?.trim() || undefined,
      },
      subject: "Your cleat request has been accepted!",
      htmlContent: `
        <h2>Your cleat request has been accepted!</h2>
        <p>Hello ${escapeHtml(firstName)},</p>
        <p>Great news! Your request for cleats on Help2Play has been accepted.</p>
        <p>The cleats are now reserved for you.</p>
        <p>Please sign in to your Help2Play account to review the request and arrange the handover.</p>
        <p>
          <a href="${process.env.NEXT_PUBLIC_SITE_URL}/account">
            Open My Account
          </a>
        </p>
        <p>Help2Play</p>
      `,
      textContent:
        "Great news! Your cleat request on Help2Play has been accepted. " +
        "Please sign in to your account to review the request and arrange the handover.",
    });

    // 12. Record successful delivery.
    const { error: updateError } = await admin
      .from("cleat_reservations")
      .update({
        requester_acceptance_notification_sent_at:
          new Date().toISOString(),
      })
      .eq("id", reservationId)
      .is("requester_acceptance_notification_sent_at", null);

    if (updateError) {
      console.error(
        "Acceptance notification delivered, but recording it failed.",
        updateError
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Acceptance notification failed:", error);

    return NextResponse.json(
      { error: "Notification could not be sent." },
      { status: 500 }
    );
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };

    return entities[character];
  });
}
