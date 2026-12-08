CREATE OR REPLACE FUNCTION public.release_cleat_reservation (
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
    v_requester_id uuid;
    v_listing_status text;
    v_reservation_status text;
    v_owner_confirmed_at timestamptz;
    v_requester_confirmed_at timestamptz;
    v_notification text;
    v_rows integer;
    v_user_id uuid := auth.uid();
    v_now timestamptz := pg_catalog.now();

BEGIN

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF p_message IS NULL
       OR pg_catalog.length(pg_catalog.btrim(p_message)) = 0
       OR pg_catalog.length(pg_catalog.btrim(p_message)) > 500 THEN
        RAISE EXCEPTION
            'A personal message between 1 and 500 characters is required';
    END IF;

    -- Read listing ID without locking the reservation.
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

    -- Lock reservation second.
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

    -- Once either participant confirms handover,
    -- cancellation is no longer permitted.
    IF v_owner_confirmed_at IS NOT NULL
       OR v_requester_confirmed_at IS NOT NULL THEN
        RAISE EXCEPTION
            'Handover has already been confirmed. The exchange cannot be cancelled';
    END IF;

    IF v_user_id = v_owner_id THEN
        v_notification :=
            'The owner has cancelled this exchange. The cleats are now available again.';
    ELSE
        v_notification :=
            'The requester has cancelled this exchange. The cleats are now available again.';
    END IF;

    UPDATE public.cleat_reservations
    SET status = 'cancelled'
    WHERE id = p_reservation_id
      AND listing_id = v_listing_id
      AND status = 'accepted';

    GET DIAGNOSTICS v_rows = ROW_COUNT;

    IF v_rows = 0 THEN
        RAISE EXCEPTION 'Reservation is no longer active';
    END IF;

    UPDATE public.cleat_listings
    SET status = 'available',
        updated_at = v_now
    WHERE id = v_listing_id
      AND status = 'reserved';

    GET DIAGNOSTICS v_rows = ROW_COUNT;

    IF v_rows = 0 THEN
        RAISE EXCEPTION 'Listing is no longer reserved';
    END IF;

    -- Automatic cancellation notification.
    INSERT INTO public.cleat_messages (
        reservation_id,
        sender_id,
        message_type,
        message
    )
    VALUES (
        p_reservation_id,
        v_user_id,
        'cancellation',
        v_notification
    );

    -- Personal explanation.
    INSERT INTO public.cleat_messages (
        reservation_id,
        sender_id,
        message_type,
        message
    )
    VALUES (
        p_reservation_id,
        v_user_id,
        'conversation',
        pg_catalog.btrim(p_message)
    );

END;

$function$;

GRANT EXECUTE ON FUNCTION "public"."release_cleat_reservation"(uuid, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."release_cleat_reservation"(uuid, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."release_cleat_reservation"(uuid, text) TO "postgres";

REVOKE ALL ON FUNCTION "public"."release_cleat_reservation"(uuid, text) FROM PUBLIC, "anon", "service_role";
