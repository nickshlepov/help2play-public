CREATE OR REPLACE FUNCTION public.confirm_cleat_handover (
  p_reservation_id uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$

DECLARE
    v_user_id uuid := auth.uid();
    v_listing_id uuid;
    v_owner_id uuid;
    v_requester_id uuid;
    v_listing_status text;
    v_reservation_status text;
    v_owner_confirmed_at timestamptz;
    v_requester_confirmed_at timestamptz;
    v_now timestamptz := pg_catalog.now();
    v_message text;

BEGIN

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    -- Identify listing.
    SELECT r.listing_id
    INTO v_listing_id
    FROM public.cleat_reservations r
    WHERE r.id = p_reservation_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Reservation not found';
    END IF;

    -- Lock listing first.
    SELECT l.owner_id, l.status
    INTO v_owner_id, v_listing_status
    FROM public.cleat_listings l
    WHERE l.id = v_listing_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Listing not found';
    END IF;

    -- Lock reservation.
    SELECT
        r.requester_id,
        r.status,
        r.owner_confirmed_at,
        r.requester_confirmed_at
    INTO
        v_requester_id,
        v_reservation_status,
        v_owner_confirmed_at,
        v_requester_confirmed_at
    FROM public.cleat_reservations r
    WHERE r.id = p_reservation_id
      AND r.listing_id = v_listing_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Reservation not found';
    END IF;

    -- Verify participant.
    IF v_user_id IS DISTINCT FROM v_owner_id
       AND v_user_id IS DISTINCT FROM v_requester_id THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    -- Verify active exchange.
    IF v_reservation_status <> 'accepted'
       OR v_listing_status <> 'reserved' THEN
        RAISE EXCEPTION 'Reservation is not active';
    END IF;

    -- Do not accept confirmation after the 72-hour deadline.
    IF (
        v_owner_confirmed_at IS NOT NULL
        OR v_requester_confirmed_at IS NOT NULL
    )
    AND LEAST(
        COALESCE(v_owner_confirmed_at, 'infinity'::timestamptz),
        COALESCE(v_requester_confirmed_at, 'infinity'::timestamptz)
    ) <= v_now - interval '72 hours' THEN

        RAISE EXCEPTION 'The confirmation period has ended';

    END IF;

    -- Record owner's confirmation.
    IF v_user_id = v_owner_id THEN

        IF v_owner_confirmed_at IS NOT NULL THEN
            RAISE EXCEPTION 'You have already confirmed handover';
        END IF;

        UPDATE public.cleat_reservations
        SET owner_confirmed_at = v_now
        WHERE id = p_reservation_id;

        v_owner_confirmed_at := v_now;

        v_message := 'The owner has confirmed that the cleats have been handed over.';

    ELSE

        IF v_requester_confirmed_at IS NOT NULL THEN
            RAISE EXCEPTION 'You have already confirmed handover';
        END IF;

        UPDATE public.cleat_reservations
        SET requester_confirmed_at = v_now
        WHERE id = p_reservation_id;

        v_requester_confirmed_at := v_now;

        v_message := 'The requester has confirmed receipt of the cleats.';

    END IF;

    -- Record confirmation notification.
    INSERT INTO public.cleat_messages (
        reservation_id,
        sender_id,
        message_type,
        message
    )
    VALUES (
        p_reservation_id,
        v_user_id,
        'handover',
        v_message
    );

    -- If both participants have confirmed, complete immediately.
    IF v_owner_confirmed_at IS NOT NULL
       AND v_requester_confirmed_at IS NOT NULL THEN

        UPDATE public.cleat_reservations
        SET status = 'completed'
        WHERE id = p_reservation_id
          AND status = 'accepted';

        UPDATE public.cleat_listings
        SET status = 'completed',
            updated_at = v_now
        WHERE id = v_listing_id
          AND status = 'reserved';

        INSERT INTO public.cleat_messages (
            reservation_id,
            sender_id,
            message_type,
            message
        )
        VALUES (
            p_reservation_id,
            NULL,
            'handover',
            'Both participants have confirmed the handover. This exchange is now completed.'
        );

    END IF;

END;

$function$;

GRANT EXECUTE ON FUNCTION "public"."confirm_cleat_handover"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."confirm_cleat_handover"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."confirm_cleat_handover"(uuid) TO "postgres";

REVOKE ALL ON FUNCTION "public"."confirm_cleat_handover"(uuid) FROM PUBLIC, "anon", "service_role";
