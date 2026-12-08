-- Help2Play Text Safety v1.2
-- Migration 88: trusted server-side write-operation bridge
--
-- Purpose:
--   Introduce service-role-only RPC entry points for user-controlled writes.
--   The Next.js server must authenticate the caller, derive actor_id from the
--   verified Supabase session, run the shared TypeScript safety validator, and
--   then invoke these functions using the server-only service-role client.
--
-- IMPORTANT:
--   This migration intentionally does NOT revoke the existing authenticated
--   write paths. The frontend/API routes must be deployed and verified first.
--   A subsequent migration will close the legacy direct-write/RPC paths.
--
-- No rejected text is stored by these functions.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Profile save, preserving atomic legal acknowledgements and existing
--    Profile A validation/phone normalization in the canonical RPC.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trusted_save_help2play_profile_with_consents(
    p_actor_id uuid,
    p_first_name text,
    p_last_name text,
    p_team text,
    p_phone text,
    p_privacy_policy_version text,
    p_terms_of_use_version text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
    IF p_actor_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM auth.users u WHERE u.id = p_actor_id
    ) THEN
        RAISE EXCEPTION 'Valid user identity required';
    END IF;

    -- Set the verified actor context for existing auth.uid()-based RPC logic.
    PERFORM pg_catalog.set_config(
        'request.jwt.claim.sub', p_actor_id::text, true
    );

    PERFORM public.save_help2play_profile_with_consents(
        p_first_name,
        p_last_name,
        p_team,
        p_phone,
        p_privacy_policy_version,
        p_terms_of_use_version
    );
END;
$function$;


-- ---------------------------------------------------------------------------
-- 2. Listing draft creation. Only the authenticated server operation can
--    supply owner_id; the API must derive it from the verified session.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trusted_create_cleat_listing_draft(
    p_actor_id uuid,
    p_brand text,
    p_size text,
    p_condition text,
    p_notes text,
    p_handover_methods text[]
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_listing_id uuid;
BEGIN
    IF p_actor_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM auth.users u WHERE u.id = p_actor_id
    ) THEN
        RAISE EXCEPTION 'Valid user identity required';
    END IF;

    IF p_size IS NULL OR pg_catalog.btrim(p_size) = '' THEN
        RAISE EXCEPTION 'Size is required';
    END IF;
    IF p_condition IS NULL OR p_condition NOT IN (
        'New', 'Like new', 'Used — good condition'
    ) THEN
        RAISE EXCEPTION 'Invalid cleat condition';
    END IF;
    IF p_brand IS NOT NULL AND pg_catalog.char_length(pg_catalog.btrim(p_brand)) > 100 THEN
        RAISE EXCEPTION 'Brand must be 100 characters or fewer';
    END IF;
    IF p_notes IS NOT NULL AND pg_catalog.char_length(pg_catalog.btrim(p_notes)) > 250 THEN
        RAISE EXCEPTION 'Notes must be 250 characters or fewer';
    END IF;
    IF p_handover_methods IS NULL
       OR pg_catalog.cardinality(p_handover_methods) < 1
       OR EXISTS (
            SELECT 1
            FROM pg_catalog.unnest(p_handover_methods) AS method
            WHERE method IS NULL
               OR method NOT IN ('weekday_practice', 'weekend_practice', 'club_office')
       )
       OR pg_catalog.cardinality(p_handover_methods) <> (
            SELECT pg_catalog.count(DISTINCT method)::integer
            FROM pg_catalog.unnest(p_handover_methods) AS method
       ) THEN
        RAISE EXCEPTION 'Invalid handover methods';
    END IF;

    INSERT INTO public.cleat_listings (
        owner_id, brand, size, condition, notes, handover_methods, status
    ) VALUES (
        p_actor_id,
        NULLIF(pg_catalog.btrim(p_brand), ''),
        pg_catalog.btrim(p_size),
        p_condition,
        NULLIF(pg_catalog.btrim(p_notes), ''),
        p_handover_methods,
        'draft'
    )
    RETURNING id INTO v_listing_id;

    RETURN v_listing_id;
END;
$function$;


-- ---------------------------------------------------------------------------
-- 3. Listing update. Reuses the existing canonical RPC so its ownership,
--    status, reserved-listing and handover-confirmation rules remain intact.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trusted_update_cleat_listing(
    p_actor_id uuid,
    p_listing_id uuid,
    p_brand text,
    p_size text,
    p_condition text,
    p_notes text,
    p_handover_methods text[],
    p_message text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
    IF p_actor_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM auth.users u WHERE u.id = p_actor_id
    ) THEN
        RAISE EXCEPTION 'Valid user identity required';
    END IF;

    PERFORM pg_catalog.set_config(
        'request.jwt.claim.sub', p_actor_id::text, true
    );

    PERFORM public.update_cleat_listing(
        p_listing_id,
        p_brand,
        p_size,
        p_condition,
        p_notes,
        p_handover_methods,
        p_message
    );
END;
$function$;


-- ---------------------------------------------------------------------------
-- 4. Initial request. Reuses the current three-argument RPC, including the
--    safety-notice acknowledgement and rate-limit logic.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trusted_create_cleat_request(
    p_actor_id uuid,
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
    v_reservation_id uuid;
BEGIN
    IF p_actor_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM auth.users u WHERE u.id = p_actor_id
    ) THEN
        RAISE EXCEPTION 'Valid user identity required';
    END IF;

    PERFORM pg_catalog.set_config(
        'request.jwt.claim.sub', p_actor_id::text, true
    );

    v_reservation_id := public.create_rate_limited_cleat_request(
        p_listing_id,
        p_message,
        p_safety_notice_version
    );

    RETURN v_reservation_id;
END;
$function$;


-- ---------------------------------------------------------------------------
-- 5. User-authored conversation message. The canonical database participant
--    and request-status predicate remains authoritative. TypeScript performs
--    the field-specific content checks before this RPC is called.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trusted_send_cleat_conversation_message(
    p_actor_id uuid,
    p_reservation_id uuid,
    p_message text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_message_id uuid;
    v_clean_message text := pg_catalog.btrim(p_message);
BEGIN
    IF p_actor_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM auth.users u WHERE u.id = p_actor_id
    ) THEN
        RAISE EXCEPTION 'Valid user identity required';
    END IF;

    IF v_clean_message IS NULL
       OR pg_catalog.char_length(v_clean_message) < 1
       OR pg_catalog.char_length(v_clean_message) > 500 THEN
        RAISE EXCEPTION 'Message must contain 1–500 characters';
    END IF;

    PERFORM pg_catalog.set_config(
        'request.jwt.claim.sub', p_actor_id::text, true
    );

    IF NOT public.can_send_cleat_conversation_message(p_reservation_id) THEN
        RAISE EXCEPTION 'You cannot send a message in this conversation';
    END IF;

    INSERT INTO public.cleat_messages (
        reservation_id, sender_id, message_type, message
    ) VALUES (
        p_reservation_id, p_actor_id, 'conversation', v_clean_message
    )
    RETURNING id INTO v_message_id;

    RETURN v_message_id;
END;
$function$;


-- ---------------------------------------------------------------------------
-- 6. Acceptance message. This is user-authored text too; the server applies
--    post-acceptance text rules (contact details allowed, payment/commercial
--    and inappropriate content still rejected) before calling this wrapper.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trusted_accept_cleat_request(
    p_actor_id uuid,
    p_reservation_id uuid,
    p_message text,
    p_safety_notice_version text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
    IF p_actor_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM auth.users u WHERE u.id = p_actor_id
    ) THEN
        RAISE EXCEPTION 'Valid user identity required';
    END IF;

    PERFORM pg_catalog.set_config(
        'request.jwt.claim.sub', p_actor_id::text, true
    );

    PERFORM public.accept_cleat_request(
        p_reservation_id,
        p_message,
        p_safety_notice_version
    );
END;
$function$;


-- ---------------------------------------------------------------------------
-- 7. Expose only to the server's service-role client. No browser role receives
--    EXECUTE permission on these new entry points.
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.trusted_save_help2play_profile_with_consents(
    uuid, text, text, text, text, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trusted_save_help2play_profile_with_consents(
    uuid, text, text, text, text, text, text
) TO service_role;

REVOKE ALL ON FUNCTION public.trusted_create_cleat_listing_draft(
    uuid, text, text, text, text, text[]
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trusted_create_cleat_listing_draft(
    uuid, text, text, text, text, text[]
) TO service_role;

REVOKE ALL ON FUNCTION public.trusted_update_cleat_listing(
    uuid, uuid, text, text, text, text, text[], text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trusted_update_cleat_listing(
    uuid, uuid, text, text, text, text, text[], text
) TO service_role;

REVOKE ALL ON FUNCTION public.trusted_create_cleat_request(
    uuid, uuid, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trusted_create_cleat_request(
    uuid, uuid, text, text
) TO service_role;

REVOKE ALL ON FUNCTION public.trusted_send_cleat_conversation_message(
    uuid, uuid, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trusted_send_cleat_conversation_message(
    uuid, uuid, text
) TO service_role;

REVOKE ALL ON FUNCTION public.trusted_accept_cleat_request(
    uuid, uuid, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trusted_accept_cleat_request(
    uuid, uuid, text, text
) TO service_role;

COMMIT;
