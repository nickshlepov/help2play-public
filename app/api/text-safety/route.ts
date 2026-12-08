import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  validateName,
  validatePublicListing,
  validateRequestMessage,
  type RejectionCategory,
} from "@/lib/text-safety/validator";

function reply(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" },
  });
}

function text(value: unknown, max: number): string | null {
  return typeof value === "string" && value.length <= max ? value.trim() : null;
}

async function logRejection(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  userId: string,
  category: RejectionCategory,
  field: string,
) {
  const { error } = await admin.from("help2play_text_safety_rejections").insert({
    user_id: userId,
    rejection_category: category,
    affected_field: field,
  });
  if (error) console.error("Text-safety rejection logging failed:", error.message);
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return reply({ error: "Invalid request body." }, 400);
    body = parsed as Record<string, unknown>;
  } catch {
    return reply({ error: "Invalid request body." }, 400);
  }

  try {
    const session = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await session.auth.getUser();
    if (authError || !user) return reply({ error: "Your session has expired. Please sign in again." }, 401);

    const admin = createSupabaseAdminClient();
    const operation = body.operation;
    const rejectIfNeeded = async (result: ReturnType<typeof validateName>, field: string) => {
      if (result.ok) return null;
      if (result.category) await logRejection(admin, user.id, result.category, field);
      return reply({ error: result.message }, 400);
    };

    if (operation === "profile") {
      const firstName = text(body.firstName, 20);
      const rawLastName = body.lastName;
      const phone = text(body.phone, 30);
      if (firstName === null || (body.phone != null && phone === null)) {
        return reply({ error: "Please check your profile details and try again." }, 400);
      }
      if (
        typeof rawLastName !== "string" ||
        !rawLastName.trim() ||
        rawLastName.trim().length > 30
      ) {
        return reply({ error: "Please enter your last name (1–30 characters)." }, 400);
      }

const lastName = rawLastName.trim();
      let failed = await rejectIfNeeded(validateName(firstName), "first_name");
      if (failed) return failed;
      failed = await rejectIfNeeded(validateName(lastName), "last_name");
      if (failed) return failed;
      const { error } = await admin.rpc("trusted_save_help2play_profile_with_consents", {
        p_actor_id: user.id,
        p_first_name: firstName,
        p_last_name: lastName,
        p_team: null,
        p_phone: phone || null,
        p_privacy_policy_version: "1.0",
        p_terms_of_use_version: "1.0",
      });
      if (error) {
        console.error("Trusted profile save failed:", error);
        return reply({ error: "We couldn't save your profile. Please check your details and try again." }, 400);
      }
      return reply({ success: true });
    }

    if (operation === "listing-draft") {
      const brand = text(body.brand, 100);
      const notes = text(body.notes, 250);
      if ((body.brand != null && brand === null) || (body.notes != null && notes === null)) return reply({ error: "Please check your listing details." }, 400);
      const brandValidation = validatePublicListing(brand, null);
      const descriptionValidation = validatePublicListing(null, notes);
      const validation = !brandValidation.ok ? brandValidation : descriptionValidation;
      if (!validation.ok) {
        if (validation.category) await logRejection(admin, user.id, validation.category, !brandValidation.ok ? "listing_brand" : "listing_description");
        return reply({ error: validation.message }, 400);
      }
      const size = text(body.size, 40);
      const condition = text(body.condition, 40);
      const methods = body.handoverMethods;
      if (!size || !condition || !Array.isArray(methods) || !methods.every((item) => typeof item === "string")) return reply({ error: "Please check your listing details." }, 400);
      const { data: listingId, error } = await admin.rpc("trusted_create_cleat_listing_draft", {
        p_actor_id: user.id, p_brand: brand || null, p_size: size, p_condition: condition,
        p_notes: notes || null, p_handover_methods: methods,
      });
      if (error || !listingId) {
        const message = error?.message || "";
        const userMessage = [
          "You have reached the limit of 10 listing attempts in 24 hours. Please try again later.",
          "You have reached the limit of 30 listing attempts in 7 days. Please try again later.",
          "You already have an identical active listing. You can create another once the existing listing is withdrawn or completed.",
        ].find((knownMessage) => message.includes(knownMessage));
        if (!userMessage) console.error("Trusted listing draft creation failed:", error);
        return reply({ error: userMessage || "Could not create the listing. Please try again." }, 400);
      }
      return reply({ listingId });
    }

    if (operation === "request") {
      const listingId = text(body.listingId, 36);
      const message = text(body.message, 500);
      if (!listingId || !message) return reply({ error: "Please enter a message of 1–500 characters." }, 400);
      const validation = validateRequestMessage(message, false);
      if (!validation.ok) {
        if (validation.category) await logRejection(admin, user.id, validation.category, "request_message");
        const userMessage = validation.category === "inappropriate_content"
          ? "Your message contains language that isn't appropriate for our community. Please revise it and try again."
          : validation.category === "commercial_payment" || validation.category === "contact_details"
            ? "For everyone's safety, requests can't include payment details or personal contact information. You can exchange contact information after a request is accepted."
            : "Your message can't be sent. Please review it and try again.";
        return reply({ error: userMessage }, 400);
      }
      const { data: reservationId, error } = await admin.rpc("trusted_create_cleat_request", {
        p_actor_id: user.id, p_listing_id: listingId, p_message: message, p_safety_notice_version: "1.0",
      });
      if (error) {
        console.error("Trusted request creation failed:", error);
        return reply({ error: error.message }, 400);
      }
      return reply({ reservationId });
    }

    if (operation === "message") {
      const reservationId = text(body.reservationId, 36);
      const message = text(body.message, 500);
      if (!reservationId || !message) return reply({ error: "Messages must contain between 1 and 500 characters." }, 400);
      const { data: reservation, error: reservationError } = await admin
        .from("cleat_reservations").select("status").eq("id", reservationId).maybeSingle();
      if (reservationError || !reservation) return reply({ error: "This conversation is no longer available." }, 404);
      const accepted = reservation.status === "accepted";
      const validation = validateRequestMessage(message, accepted);
      if (!validation.ok) {
        if (validation.category) await logRejection(admin, user.id, validation.category, "request_message");
        return reply({ error: validation.message }, 400);
      }
      const { data: messageId, error } = await admin.rpc("trusted_send_cleat_conversation_message", {
        p_actor_id: user.id, p_reservation_id: reservationId, p_message: message,
      });
      if (error || !messageId) return reply({ error: "We couldn't send your message. Please try again." }, 400);
      const { data: savedMessage, error: readError } = await admin
        .from("cleat_messages").select("id, sender_id, message_type, message, created_at").eq("id", messageId).single();
      if (readError || !savedMessage) return reply({ error: "Your message was sent, but could not be refreshed. Reload the conversation." }, 200);
      return reply({ message: savedMessage });
    }

    if (operation === "accept") {
      const reservationId = text(body.reservationId, 36);
      const message = "The request has been accepted. The cleats are now reserved.";
      if (!reservationId) return reply({ error: "Invalid request." }, 400);
      const validation = validateRequestMessage(message, true);
      if (!validation.ok) return reply({ error: validation.message }, 400);
      const { error } = await admin.rpc("trusted_accept_cleat_request", {
        p_actor_id: user.id, p_reservation_id: reservationId, p_message: message, p_safety_notice_version: "1.0",
      });
      if (error) return reply({ error: "We couldn't accept this request. Please reload and try again." }, 400);
      return reply({ success: true });
    }

    if (operation === "decline") {
      const reservationId = text(body.reservationId, 36);
      if (!reservationId) return reply({ error: "Invalid request." }, 400);
      const { error } = await admin.rpc("trusted_decline_cleat_request", {
        p_actor_id: user.id,
        p_reservation_id: reservationId,
      });
      if (error) {
        console.error("Trusted request decline failed:", error);
        return reply({ error: "We couldn't decline this request. Please reload and try again." }, 400);
      }
      return reply({ success: true });
    }

    if (operation === "listing-update") {
      const listingId = text(body.listingId, 36);
      const brand = text(body.brand, 100);
      const notes = text(body.notes, 250);
      const message = text(body.message, 500);
      const size = text(body.size, 40);
      const condition = text(body.condition, 40);
      const methods = body.handoverMethods;
      if (!listingId || !size || !condition || !Array.isArray(methods) || !methods.every((item) => typeof item === "string") || (body.brand != null && brand === null) || (body.notes != null && notes === null) || (body.message != null && message === null)) return reply({ error: "Please check your listing details." }, 400);
      const brandValidation = validatePublicListing(brand, null);
      const descriptionValidation = validatePublicListing(null, notes);
      const validation = !brandValidation.ok ? brandValidation : descriptionValidation;
      if (!validation.ok) {
        if (validation.category) await logRejection(admin, user.id, validation.category, !brandValidation.ok ? "listing_brand" : "listing_description");
        return reply({ error: validation.message }, 400);
      }
      const { data: listing, error: listingError } = await admin.from("cleat_listings").select("status").eq("id", listingId).eq("owner_id", user.id).maybeSingle();
      if (listingError || !listing) return reply({ error: "We couldn't find this listing." }, 404);
      if (listing.status === "reserved") {
        const { data: reservations } = await admin.from("cleat_reservations").select("id").eq("listing_id", listingId).eq("status", "accepted").limit(1);
        if (!reservations?.[0] || !message) return reply({ error: "Please explain the changes to the other participant." }, 400);
        const msgValidation = validateRequestMessage(message, true);
        if (!msgValidation.ok) {
          if (msgValidation.category) await logRejection(admin, user.id, msgValidation.category, "request_message");
          return reply({ error: msgValidation.message }, 400);
        }
      }
      const { error } = await admin.rpc("trusted_update_cleat_listing", {
        p_actor_id: user.id, p_listing_id: listingId, p_brand: brand || null, p_size: size,
        p_condition: condition, p_notes: notes || null, p_handover_methods: methods, p_message: message || null,
      });
      if (error) return reply({ error: "We couldn't update this listing. Please try again." }, 400);
      return reply({ success: true });
    }

    if (operation === "withdraw") {
      const listingId = text(body.listingId, 36);
      const message = text(body.message, 500);
      if (!listingId || (body.message != null && message === null)) return reply({ error: "Please check your withdrawal message." }, 400);
      const { data: listing } = await admin.from("cleat_listings").select("status").eq("id", listingId).eq("owner_id", user.id).maybeSingle();
      if (!listing) return reply({ error: "We couldn't find this listing." }, 404);
      if (listing.status === "reserved") {
        if (!message) return reply({ error: "Please explain why you're withdrawing these cleats." }, 400);
        const validation = validateRequestMessage(message, true);
        if (!validation.ok) {
          if (validation.category) await logRejection(admin, user.id, validation.category, "request_message");
          return reply({ error: validation.message }, 400);
        }
      }
      const { error } = await admin.rpc("trusted_withdraw_cleat_listing", { p_actor_id: user.id, p_listing_id: listingId, p_message: message || null });
      if (error) return reply({ error: "We couldn't withdraw this listing. Please try again." }, 400);
      return reply({ success: true });
    }

    if (operation === "release") {
      const reservationId = text(body.reservationId, 36);
      const message = text(body.message, 500);
      if (!reservationId || !message) return reply({ error: "Please enter a message of 1–500 characters." }, 400);
      const validation = validateRequestMessage(message, true);
      if (!validation.ok) {
        if (validation.category) await logRejection(admin, user.id, validation.category, "request_message");
        return reply({ error: validation.message }, 400);
      }
      const { error } = await admin.rpc("trusted_release_cleat_reservation", { p_actor_id: user.id, p_reservation_id: reservationId, p_message: message });
      if (error) return reply({ error: "We couldn't cancel this exchange. Please reload and try again." }, 400);
      return reply({ success: true });
    }

    return reply({ error: "Unknown text-safety operation." }, 400);
  } catch (error) {
    console.error("Text-safety request failed:", error);
    return reply({ error: "We couldn't complete this action. Please try again." }, 500);
  }
}
