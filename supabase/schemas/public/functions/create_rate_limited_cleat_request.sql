CREATE OR REPLACE FUNCTION public.create_rate_limited_cleat_request (
  p_listing_id uuid,
  p_message    text DEFAULT NULL::text
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$

DECLARE
    v_requester_id uuid;
    v_email text;
    v_listing_owner_id uuid;
    v_listing_status text;
    v_recent_count integer;
    v_reservation_id uuid;

BEGIN

    v_requester_id := auth.uid();

    IF v_requester_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.parent_contacts pc
        WHERE pc.user_id = v_requester_id
          AND pg_catalog.length(
              pg_catalog.btrim(pc.first_name)
          ) > 0
    ) THEN
        RAISE EXCEPTION
            'Complete your Help2Play profile before requesting cleats';
    END IF;

    -- Use the verified account email from Supabase Auth,
    -- not client input.

    SELECT pg_catalog.lower(pg_catalog.btrim(u.email))
    INTO v_email
    FROM auth.users u
    WHERE u.id = v_requester_id
      AND u.email_confirmed_at IS NOT NULL;

    IF NOT FOUND
       OR v_email IS NULL
       OR pg_catalog.length(v_email) < 3
       OR pg_catalog.length(v_email) > 254 THEN
        RAISE EXCEPTION
            'A verified account email is required';
    END IF;

    IF p_message IS NOT NULL
       AND pg_catalog.length(p_message) > 500 THEN
        RAISE EXCEPTION
            'Message must be 500 characters or fewer';
    END IF;

    -- Lock the listing and retrieve its owner and status.

    SELECT l.owner_id, l.status
    INTO v_listing_owner_id, v_listing_status
    FROM public.cleat_listings l
    WHERE l.id = p_listing_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Listing not found';
    END IF;

    -- Prevent owners from requesting their own listings.
    -- This check is enforced by the database, not just the UI.

    IF v_listing_owner_id = v_requester_id THEN
        RAISE EXCEPTION 'You cannot request your own listing';
    END IF;

    IF v_listing_status <> 'available' THEN
        RAISE EXCEPTION 'Listing is not available';
    END IF;

    -- All statuses count, including cancellations and declines.

    SELECT pg_catalog.count(*)::integer
    INTO v_recent_count
    FROM public.cleat_reservations r
    WHERE r.listing_id = p_listing_id
      AND pg_catalog.lower(
          pg_catalog.btrim(r.requester_email)
      ) = v_email
      AND r.created_at >=
          pg_catalog.now() - interval '24 hours';

    IF v_recent_count >= 5 THEN
        RAISE EXCEPTION
            'Request limit reached: maximum 5 requests per listing per email in 24 hours';
    END IF;

    -- Create the reservation.

    INSERT INTO public.cleat_reservations
        (listing_id, requester_id, requester_email, message, status)
    VALUES
        (p_listing_id, v_requester_id, v_email, p_message, 'pending')
    RETURNING id INTO v_reservation_id;

    -- Add the initial request message to the canonical conversation history.

    IF p_message IS NOT NULL
       AND pg_catalog.length(pg_catalog.btrim(p_message)) > 0 THEN

        INSERT INTO public.cleat_messages
            (reservation_id, sender_id, message_type, message)
        VALUES
            (
                v_reservation_id,
                v_requester_id,
                'conversation',
                pg_catalog.btrim(p_message)
            );

    END IF;

    RETURN v_reservation_id;

END;

$function$;

GRANT EXECUTE ON FUNCTION "public"."create_rate_limited_cleat_request"(uuid, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."create_rate_limited_cleat_request"(uuid, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."create_rate_limited_cleat_request"(uuid, text) TO "postgres";

REVOKE ALL ON FUNCTION "public"."create_rate_limited_cleat_request"(uuid, text) FROM PUBLIC, "anon", "service_role";
