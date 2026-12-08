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

    // 3. Create a separate, server-only administrative client.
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
          "id, listing_id, requester_id, status, owner_notification_sent_at"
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

    // 5. Verify that the authenticated user created this reservation.
    if (reservation.requester_id !== user.id) {
      return NextResponse.json(
        { error: "Not authorized." },
        { status: 403 }
      );
    }

    // 5a. Only notify for pending reservations.
    if (reservation.status !== "pending") {
        return NextResponse.json(
            { error: "Reservation is no longer pending." },
            { status: 409 }
        );
    }

    // 6. Prevent repeat notifications after successful delivery.
    if (reservation.owner_notification_sent_at) {
      return NextResponse.json({
        success: true,
        alreadySent: true,
      });
    }

    // 7. Retrieve the listing owner.
    const { data: listing, error: listingError } = await admin
      .from("cleat_listings")
      .select("owner_id")
      .eq("id", reservation.listing_id)
      .maybeSingle();

    if (listingError || !listing) {
      return NextResponse.json(
        { error: "Listing not found." },
        { status: 404 }
      );
    }

    // 8. Retrieve the owner's verified account email.
    const {
      data: { user: owner },
      error: ownerError,
    } = await admin.auth.admin.getUserById(listing.owner_id);

    if (
      ownerError ||
      !owner ||
      !owner.email ||
      !owner.email_confirmed_at
    ) {
      return NextResponse.json(
        { error: "Listing owner email unavailable." },
        { status: 422 }
      );
    }

    // 9. Retrieve the owner's first name.
    const { data: ownerProfile } = await admin
      .from("parent_contacts")
      .select("first_name")
      .eq("user_id", listing.owner_id)
      .maybeSingle();

    // 10. Send the notification.
    await sendEmail({
      to: {
        email: owner.email,
        name: ownerProfile?.first_name?.trim() || undefined,
      },
      subject: "Someone has requested your cleats",
      htmlContent: `
        <h2>New cleat request</h2>
        <p>Hello ${escapeHtml(ownerProfile?.first_name?.trim() || "there")},</p>
        <p>Someone has requested your cleats on Help2Play.</p>
        <p>Please sign in to your Help2Play account to review the request.</p>
        <p><a href="${process.env.NEXT_PUBLIC_SITE_URL}/account">
          Open My Account
        </a></p>
        <p>Help2Play</p>
      `,
      textContent:
        "Someone has requested your cleats on Help2Play. " +
        "Please sign in to your account to review the request.",
    });

    // 11. Record successful delivery.
    const { error: updateError } = await admin
      .from("cleat_reservations")
      .update({
        owner_notification_sent_at: new Date().toISOString(),
      })
      .eq("id", reservationId)
      .is("owner_notification_sent_at", null);

    if (updateError) {
      console.error(
        "Notification delivery succeeded, but recording it failed.",
        updateError
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Application notification failed:", error);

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
