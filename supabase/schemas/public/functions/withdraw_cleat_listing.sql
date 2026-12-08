CREATE OR REPLACE FUNCTION public.withdraw_cleat_listing (
  p_listing_id uuid,
  p_message    text DEFAULT NULL::text
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$

DECLARE
    v_owner_id uuid;
    v_listing_status text;
    v_reservation_id uuid;
    v_accepted_count integer;
    v_request record;
    v_owner_confirmed_at timestamptz;
    v_requester_confirmed_at timestamptz;

BEGIN

    -- Require an authenticated user.
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    -- Lock the listing and verify ownership.
    SELECT l.owner_id, l.status
    INTO v_owner_id, v_listing_status
    FROM public.cleat_listings AS l
    WHERE l.id = p_listing_id
    FOR UPDATE;

    IF NOT FOUND
       OR v_owner_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    -- Reject listings that cannot be withdrawn.
    IF v_listing_status IN ('completed', 'withdrawn') THEN
        RAISE EXCEPTION
            'Listing cannot be withdrawn from its current state';
    END IF;

    -- Reserved listings require a personal explanation.
    IF v_listing_status = 'reserved' THEN

        IF p_message IS NULL
           OR pg_catalog.btrim(p_message) = '' THEN
            RAISE EXCEPTION
                'A personal message is required when withdrawing a reserved listing';
        END IF;

        IF pg_catalog.length(pg_catalog.btrim(p_message)) > 500 THEN
            RAISE EXCEPTION
                'Personal message must be 500 characters or fewer';
        END IF;

        -- Verify exactly one accepted reservation exists.
        SELECT pg_catalog.count(*)::integer
        INTO v_accepted_count
        FROM public.cleat_reservations AS r
        WHERE r.listing_id = p_listing_id
          AND r.status = 'accepted';

        IF v_accepted_count <> 1 THEN
            RAISE EXCEPTION
                'Reserved listing must have exactly one accepted reservation';
        END IF;

        -- Lock the accepted reservation.
        SELECT
            r.id,
            r.owner_confirmed_at,
            r.requester_confirmed_at
        INTO
            v_reservation_id,
            v_owner_confirmed_at,
            v_requester_confirmed_at
        FROM public.cleat_reservations AS r
        WHERE r.listing_id = p_listing_id
          AND r.status = 'accepted'
        FOR UPDATE;

        -- Once either participant confirms handover,
        -- the listing cannot be withdrawn.
        IF v_owner_confirmed_at IS NOT NULL
           OR v_requester_confirmed_at IS NOT NULL THEN
            RAISE EXCEPTION
                'Handover has already been confirmed. The listing cannot be withdrawn';
        END IF;

        -- Cancel the accepted reservation.
        UPDATE public.cleat_reservations
        SET status = 'cancelled'
        WHERE id = v_reservation_id;

        -- Insert the automatic cancellation notification.
        INSERT INTO public.cleat_messages (
            reservation_id,
            sender_id,
            message_type,
            message
        )
        VALUES (
            v_reservation_id,
            NULL,
            'cancellation',
            'The owner has withdrawn these cleats and cancelled the exchange.'
        );

        -- Insert the owner's personal explanation.
        INSERT INTO public.cleat_messages (
            reservation_id,
            sender_id,
            message_type,
            message
        )
        VALUES (
            v_reservation_id,
            auth.uid(),
            'conversation',
            pg_catalog.btrim(p_message)
        );

    END IF;

    -- Decline pending requests and record a notice for each.
    FOR v_request IN
        UPDATE public.cleat_reservations
        SET status = 'declined'
        WHERE listing_id = p_listing_id
          AND status = 'pending'
        RETURNING id
    LOOP
        INSERT INTO public.cleat_messages (
            reservation_id,
            sender_id,
            message_type,
            message
        )
        VALUES (
            v_request.id,
            NULL,
            'unavailable',
            'We''re sorry, but these cleats are no longer available. Please check the other listings.'
        );
    END LOOP;

    -- Withdraw the listing.
    UPDATE public.cleat_listings
    SET status = 'withdrawn',
        updated_at = pg_catalog.now()
    WHERE id = p_listing_id;

END;

$function$;

GRANT EXECUTE ON FUNCTION "public"."withdraw_cleat_listing"(uuid, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."withdraw_cleat_listing"(uuid, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."withdraw_cleat_listing"(uuid, text) TO "postgres";

REVOKE ALL ON FUNCTION "public"."withdraw_cleat_listing"(uuid, text) FROM PUBLIC, "anon", "service_role";
