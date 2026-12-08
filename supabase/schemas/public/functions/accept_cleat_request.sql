CREATE OR REPLACE FUNCTION public.accept_cleat_request (
  p_reservation_id uuid,
  p_message        text
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$

DECLARE
    v_listing_id uuid;
    v_owner_id uuid;
    v_listing_status text;
    v_request_status text;
    v_now timestamptz := pg_catalog.now();
    v_message text := pg_catalog.btrim(p_message);
    v_other_request record;

BEGIN

    IF v_message IS NULL
       OR pg_catalog.char_length(v_message) < 1
       OR pg_catalog.char_length(v_message) > 500 THEN
        RAISE EXCEPTION
            'Acceptance message must contain 1–500 characters';
    END IF;

    SELECT r.listing_id
    INTO v_listing_id
    FROM public.cleat_reservations r
    WHERE r.id = p_reservation_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Request not found';
    END IF;

    SELECT l.owner_id, l.status
    INTO v_owner_id, v_listing_status
    FROM public.cleat_listings l
    WHERE l.id = v_listing_id
    FOR UPDATE;

    IF NOT FOUND
       OR v_owner_id IS DISTINCT FROM (SELECT auth.uid()) THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    IF v_listing_status <> 'available' THEN
        RAISE EXCEPTION 'Listing is not available';
    END IF;

    SELECT r.status
    INTO v_request_status
    FROM public.cleat_reservations r
    WHERE r.id = p_reservation_id
      AND r.listing_id = v_listing_id
    FOR UPDATE;

    IF NOT FOUND OR v_request_status <> 'pending' THEN
        RAISE EXCEPTION 'Request is not pending';
    END IF;

    -- Accept the chosen request.
    -- No automatic reservation expiry.

    UPDATE public.cleat_reservations
    SET status = 'accepted',
        reservation_started_at = v_now
    WHERE id = p_reservation_id;

    -- Automatically decline competing requests and record
    -- the universal unavailability notice for each requester.

    FOR v_other_request IN
        UPDATE public.cleat_reservations
        SET status = 'declined'
        WHERE listing_id = v_listing_id
          AND id <> p_reservation_id
          AND status = 'pending'
        RETURNING id, requester_id
    LOOP
        INSERT INTO public.cleat_messages (
            reservation_id,
            sender_id,
            message_type,
            message
        )
        VALUES (
            v_other_request.id,
            NULL,
            'unavailable',
            'We''re sorry, but these cleats are no longer available. Please check the other listings.'
        );
    END LOOP;

    -- Mark the listing reserved.

    UPDATE public.cleat_listings
    SET status = 'reserved'
    WHERE id = v_listing_id;

    -- Save the mandatory acceptance message atomically.

    INSERT INTO public.cleat_messages (
        reservation_id,
        sender_id,
        message_type,
        message
    )
    VALUES (
        p_reservation_id,
        (SELECT auth.uid()),
        'acceptance',
        v_message
    );

END;

$function$;

GRANT EXECUTE ON FUNCTION "public"."accept_cleat_request"(uuid, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."accept_cleat_request"(uuid, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."accept_cleat_request"(uuid, text) TO "postgres";

REVOKE ALL ON FUNCTION "public"."accept_cleat_request"(uuid, text) FROM PUBLIC, "anon", "service_role";
