-- 94_ADD_MANUAL_DECLINE_AND_PREVENT_REPEAT_REQUESTS.sql
--
-- Adds secure manual request decline operations and prevents a requester from
-- repeating a request for the same listing while an earlier request is
-- pending, accepted, completed, or declined.
--
-- Cancelled and expired requests do not permanently block a new request.
-- Existing five-per-24-hour rate limiting is preserved.
-- Apply only after confirming the remote migration history is also at 93.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Manual decline RPC
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.decline_cleat_request(
    p_reservation_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_actor_id uuid;
    v_listing_id uuid;
    v_listing_owner_id uuid;
    v_listing_status text;
    v_reservation_status text;
BEGIN
    v_actor_id := auth.uid();

    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF NOT public.has_current_help2play_legal_consents() THEN
        RAISE EXCEPTION
            'Current Privacy Policy consent and Terms of Use agreement are required';
    END IF;

    -- Find the listing associated with this request.
    SELECT r.listing_id
    INTO v_listing_id
    FROM public.cleat_reservations r
    WHERE r.id = p_reservation_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Request not found';
    END IF;

    -- Lock the listing first, matching the existing acceptance/request pattern.
    SELECT l.owner_id, l.status
    INTO v_listing_owner_id, v_listing_status
    FROM public.cleat_listings l
    WHERE l.id = v_listing_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Listing not found';
    END IF;

    IF v_listing_owner_id IS DISTINCT FROM v_actor_id THEN
        RAISE EXCEPTION 'You are not authorized to decline this request';
    END IF;

    IF v_listing_status <> 'available' THEN
        RAISE EXCEPTION 'Listing is not available';
    END IF;

    -- Lock and re-check the request after acquiring the listing lock.
    SELECT r.status
    INTO v_reservation_status
    FROM public.cleat_reservations r
    WHERE r.id = p_reservation_id
      AND r.listing_id = v_listing_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Request not found';
    END IF;

    IF v_reservation_status <> 'pending' THEN
        RAISE EXCEPTION 'Only pending requests can be declined';
    END IF;

    UPDATE public.cleat_reservations
    SET status = 'declined'
    WHERE id = p_reservation_id;

    INSERT INTO public.cleat_messages (
        reservation_id,
        sender_id,
        message_type,
        message
    )
    VALUES (
        p_reservation_id,
        NULL,
        'unavailable',
        'Thanks for your interest! This pair didn''t work out this time. Please take a look at the other listings; there may be a great match for you.'
    );
END;
$function$;

-- ---------------------------------------------------------------------------
-- 2. Trusted manual decline wrapper
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.trusted_decline_cleat_request(
    p_actor_id uuid,
    p_reservation_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
    IF p_actor_id IS NULL OR NOT EXISTS (
        SELECT 1
        FROM auth.users u
        WHERE u.id = p_actor_id
    ) THEN
        RAISE EXCEPTION 'Valid user identity required';
    END IF;

    PERFORM pg_catalog.set_config(
        'request.jwt.claim.sub',
        p_actor_id::text,
        true
    );

    PERFORM public.decline_cleat_request(p_reservation_id);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 3. Request creation: legacy two-argument overload
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_rate_limited_cleat_request(
    p_listing_id uuid,
    p_message text DEFAULT NULL::text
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

    -- Use the verified account email from Supabase Auth, not client input.
    SELECT pg_catalog.lower(pg_catalog.btrim(u.email))
    INTO v_email
    FROM auth.users u
    WHERE u.id = v_requester_id
      AND u.email_confirmed_at IS NOT NULL;

    IF NOT FOUND
       OR v_email IS NULL
       OR pg_catalog.length(v_email) < 3
       OR pg_catalog.length(v_email) > 254 THEN
        RAISE EXCEPTION 'A verified account email is required';
    END IF;

    IF p_message IS NOT NULL
       AND pg_catalog.length(p_message) > 500 THEN
        RAISE EXCEPTION 'Message must be 500 characters or fewer';
    END IF;

    -- Lock the listing before checking for an earlier request. This serializes
    -- concurrent requests for the same listing.
    SELECT l.owner_id, l.status
    INTO v_listing_owner_id, v_listing_status
    FROM public.cleat_listings l
    WHERE l.id = p_listing_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Listing not found';
    END IF;

    IF v_listing_owner_id = v_requester_id THEN
        RAISE EXCEPTION 'You cannot request your own listing';
    END IF;

    IF v_listing_status <> 'available' THEN
        RAISE EXCEPTION 'Listing is not available';
    END IF;

    -- A prior pending, accepted, completed, or declined request blocks
    -- another request. Cancelled and expired requests remain eligible.
    IF EXISTS (
        SELECT 1
        FROM public.cleat_reservations r
        WHERE r.listing_id = p_listing_id
          AND r.requester_id = v_requester_id
          AND r.status IN (
              'pending',
              'accepted',
              'completed',
              'declined'
          )
    ) THEN
        RAISE EXCEPTION
            'You''ve already requested this pair. Please take a look at the other listings.';
    END IF;

    -- Preserve the existing five-per-24-hour limit, including all statuses.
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

    INSERT INTO public.cleat_reservations
        (listing_id, requester_id, requester_email, message, status)
    VALUES
        (p_listing_id, v_requester_id, v_email, p_message, 'pending')
    RETURNING id INTO v_reservation_id;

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

-- ---------------------------------------------------------------------------
-- 4. Request creation: current three-argument overload
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_rate_limited_cleat_request(
    p_listing_id uuid,
    p_message text,
    p_safety_notice_version text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_requester_id uuid := (SELECT auth.uid());
    v_email text;
    v_listing_owner_id uuid;
    v_listing_status text;
    v_recent_count integer;
    v_reservation_id uuid;
BEGIN
    IF v_requester_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF NOT public.has_current_help2play_legal_consents() THEN
        RAISE EXCEPTION
            'Current Privacy Policy consent and Terms of Use agreement are required';
    END IF;

    IF p_safety_notice_version IS DISTINCT FROM '1.0' THEN
        RAISE EXCEPTION 'Current Safety Notice acknowledgement is required';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.parent_contacts pc
        WHERE pc.user_id = v_requester_id
          AND pg_catalog.length(pg_catalog.btrim(pc.first_name)) > 0
    ) THEN
        RAISE EXCEPTION
            'Complete your Help2Play profile before requesting cleats';
    END IF;

    SELECT pg_catalog.lower(pg_catalog.btrim(u.email))
    INTO v_email
    FROM auth.users u
    WHERE u.id = v_requester_id
      AND u.email_confirmed_at IS NOT NULL;

    IF NOT FOUND
       OR v_email IS NULL
       OR pg_catalog.length(v_email) < 3
       OR pg_catalog.length(v_email) > 254 THEN
        RAISE EXCEPTION 'A verified account email is required';
    END IF;

    IF p_message IS NOT NULL
       AND pg_catalog.length(p_message) > 500 THEN
        RAISE EXCEPTION 'Message must be 500 characters or fewer';
    END IF;

    SELECT l.owner_id, l.status
    INTO v_listing_owner_id, v_listing_status
    FROM public.cleat_listings l
    WHERE l.id = p_listing_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Listing not found';
    END IF;

    IF v_listing_owner_id = v_requester_id THEN
        RAISE EXCEPTION 'You cannot request your own listing';
    END IF;

    IF v_listing_status <> 'available' THEN
        RAISE EXCEPTION 'Listing is not available';
    END IF;

    -- A prior pending, accepted, completed, or declined request blocks
    -- another request. Cancelled and expired requests remain eligible.
    IF EXISTS (
        SELECT 1
        FROM public.cleat_reservations r
        WHERE r.listing_id = p_listing_id
          AND r.requester_id = v_requester_id
          AND r.status IN (
              'pending',
              'accepted',
              'completed',
              'declined'
          )
    ) THEN
        RAISE EXCEPTION
            'You''ve already requested this pair. Please take a look at the other listings.';
    END IF;

    SELECT pg_catalog.count(*)::integer
    INTO v_recent_count
    FROM public.cleat_reservations r
    WHERE r.listing_id = p_listing_id
      AND pg_catalog.lower(pg_catalog.btrim(r.requester_email)) = v_email
      AND r.created_at >= pg_catalog.now() - interval '24 hours';

    IF v_recent_count >= 5 THEN
        RAISE EXCEPTION
            'Request limit reached: maximum 5 requests per listing per email in 24 hours';
    END IF;

    INSERT INTO public.cleat_reservations (
        listing_id,
        requester_id,
        requester_email,
        message,
        status
    )
    VALUES (
        p_listing_id,
        v_requester_id,
        v_email,
        p_message,
        'pending'
    )
    RETURNING id INTO v_reservation_id;

    IF p_message IS NOT NULL
       AND pg_catalog.length(pg_catalog.btrim(p_message)) > 0 THEN
        INSERT INTO public.cleat_messages (
            reservation_id,
            sender_id,
            message_type,
            message
        )
        VALUES (
            v_reservation_id,
            v_requester_id,
            'conversation',
            pg_catalog.btrim(p_message)
        );
    END IF;

    INSERT INTO public.help2play_legal_acknowledgements (
        user_id,
        document_type,
        document_version,
        action_type,
        listing_id,
        reservation_id
    )
    VALUES (
        v_requester_id,
        'safety_notice',
        '1.0',
        'request',
        p_listing_id,
        v_reservation_id
    );

    RETURN v_reservation_id;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 5. Update automatic-decline message in the current acceptance RPC
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.accept_cleat_request(
    p_reservation_id uuid,
    p_message text,
    p_safety_notice_version text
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
    v_user_id uuid := (SELECT auth.uid());
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF NOT public.has_current_help2play_legal_consents() THEN
        RAISE EXCEPTION 'Current Privacy Policy consent and Terms of Use agreement are required';
    END IF;

    IF p_safety_notice_version IS DISTINCT FROM '1.0' THEN
        RAISE EXCEPTION 'Current Safety Notice acknowledgement is required';
    END IF;

    IF v_message IS NULL
       OR pg_catalog.char_length(v_message) < 1
       OR pg_catalog.char_length(v_message) > 500 THEN
        RAISE EXCEPTION 'Acceptance message must contain 1–500 characters';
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

    IF NOT FOUND OR v_owner_id IS DISTINCT FROM v_user_id THEN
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

    INSERT INTO public.help2play_legal_acknowledgements (
        user_id, document_type, document_version, action_type,
        listing_id, reservation_id
    )
    VALUES (
        v_user_id, 'safety_notice', '1.0', 'accept',
        v_listing_id, p_reservation_id
    );

    UPDATE public.cleat_reservations
    SET status = 'accepted',
        reservation_started_at = v_now
    WHERE id = p_reservation_id;

    FOR v_other_request IN
        UPDATE public.cleat_reservations
        SET status = 'declined'
        WHERE listing_id = v_listing_id
          AND id <> p_reservation_id
          AND status = 'pending'
        RETURNING id, requester_id
    LOOP
        INSERT INTO public.cleat_messages (
            reservation_id, sender_id, message_type, message
        )
        VALUES (
            v_other_request.id,
            NULL,
            'unavailable',
            'Thanks for your interest! This pair didn''t work out this time. Please take a look at the other listings; there may be a great match for you.'
        );
    END LOOP;

    UPDATE public.cleat_listings
    SET status = 'reserved'
    WHERE id = v_listing_id;

    INSERT INTO public.cleat_messages (
        reservation_id, sender_id, message_type, message
    )
    VALUES (
        p_reservation_id, v_user_id, 'acceptance', v_message
    );
END;
$function$;

-- ---------------------------------------------------------------------------
-- 6. Explicit execution permissions
-- ---------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.decline_cleat_request(uuid)
    FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.decline_cleat_request(uuid)
    TO authenticated;

REVOKE ALL ON FUNCTION public.trusted_decline_cleat_request(uuid, uuid)
    FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.trusted_decline_cleat_request(uuid, uuid)
    TO service_role;

COMMIT;
