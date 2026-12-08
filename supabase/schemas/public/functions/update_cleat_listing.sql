CREATE OR REPLACE FUNCTION public.update_cleat_listing (
  p_listing_id       uuid,
  p_brand            text,
  p_size             text,
  p_condition        text,
  p_notes            text,
  p_handover_methods text[],
  p_message          text   DEFAULT NULL::text
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$

DECLARE
    v_owner_id uuid;
    v_status text;
    v_reservation_id uuid;
    v_accepted_count integer;
    v_owner_confirmed_at timestamptz;
    v_requester_confirmed_at timestamptz;

BEGIN

    -- Require an authenticated user.
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    -- Validate required fields.
    IF p_size IS NULL OR pg_catalog.btrim(p_size) = '' THEN
        RAISE EXCEPTION 'Size is required';
    END IF;

    IF p_condition IS NULL
       OR p_condition NOT IN (
           'New',
           'Like new',
           'Used — good condition'
       ) THEN
        RAISE EXCEPTION 'Invalid cleat condition';
    END IF;

    -- Validate optional text fields.
    IF p_brand IS NOT NULL
       AND pg_catalog.length(pg_catalog.btrim(p_brand)) > 100 THEN
        RAISE EXCEPTION 'Brand must be 100 characters or fewer';
    END IF;

    IF p_notes IS NOT NULL
       AND pg_catalog.length(pg_catalog.btrim(p_notes)) > 250 THEN
        RAISE EXCEPTION 'Notes must be 250 characters or fewer';
    END IF;

    -- Validate handover methods.
    IF p_handover_methods IS NULL
       OR pg_catalog.cardinality(p_handover_methods) < 1
       OR EXISTS (
           SELECT 1
           FROM pg_catalog.unnest(p_handover_methods) AS method
           WHERE method IS NULL
              OR method NOT IN (
                  'weekday_practice',
                  'weekend_practice',
                  'club_office'
              )
       )
       OR pg_catalog.cardinality(p_handover_methods) <>
          (
              SELECT pg_catalog.count(DISTINCT method)::integer
              FROM pg_catalog.unnest(p_handover_methods) AS method
          ) THEN
        RAISE EXCEPTION 'Invalid handover methods';
    END IF;

    -- Lock the listing and verify ownership.
    SELECT l.owner_id, l.status
    INTO v_owner_id, v_status
    FROM public.cleat_listings AS l
    WHERE l.id = p_listing_id
    FOR UPDATE;

    IF NOT FOUND OR v_owner_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    -- Only available and reserved listings can be edited.
    IF v_status NOT IN ('available', 'reserved') THEN
        RAISE EXCEPTION
            'Only available or reserved listings can be edited';
    END IF;

    -- Reserved listings require a personal explanation.
    IF v_status = 'reserved' THEN

        IF p_message IS NULL
           OR pg_catalog.btrim(p_message) = '' THEN
            RAISE EXCEPTION
                'A personal message is required when editing a reserved listing';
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

        -- Lock the accepted reservation and retrieve confirmations.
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
        -- the listing cannot be edited.
        IF v_owner_confirmed_at IS NOT NULL
           OR v_requester_confirmed_at IS NOT NULL THEN
            RAISE EXCEPTION
                'Handover has already been confirmed. The listing cannot be edited';
        END IF;

    END IF;

    -- Update the listing.
    UPDATE public.cleat_listings
    SET brand = NULLIF(pg_catalog.btrim(p_brand), ''),
        size = pg_catalog.btrim(p_size),
        condition = p_condition,
        notes = NULLIF(pg_catalog.btrim(p_notes), ''),
        handover_methods = p_handover_methods,
        updated_at = pg_catalog.now()
    WHERE id = p_listing_id;

    -- Notify the requester when a reserved listing is edited.
    IF v_status = 'reserved' THEN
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

END;

$function$;

GRANT EXECUTE ON FUNCTION "public"."update_cleat_listing"(uuid, text, text, text, text, text[], text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."update_cleat_listing"(uuid, text, text, text, text, text[], text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."update_cleat_listing"(uuid, text, text, text, text, text[], text) TO "postgres";

REVOKE ALL ON FUNCTION "public"."update_cleat_listing"(uuid, text, text, text, text, text[], text) FROM PUBLIC, "anon", "service_role";
