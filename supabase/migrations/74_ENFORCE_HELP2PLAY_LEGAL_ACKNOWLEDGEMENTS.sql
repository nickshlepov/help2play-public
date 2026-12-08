-- Help2Play Migration 74
-- Adds the legal acknowledgement ledger and new consent-aware RPCs.
--
-- DEPLOYMENT SAFETY:
-- This migration is intentionally backward-compatible with the currently
-- deployed frontend. It DOES NOT revoke or modify the existing two-argument
-- Request/Accept RPCs. The current frontend therefore continues to work.
--
-- After the updated frontend is deployed and verified, a separate migration
-- must revoke EXECUTE on the legacy two-argument RPCs. Until that cutover,
-- legacy clients can still call those old RPCs without acknowledgements.
--
-- Document versions for this pilot release: 1.0.

BEGIN;

-- 1. Append-only legal acknowledgement ledger.
CREATE TABLE public.help2play_legal_acknowledgements (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    document_type text NOT NULL
        CHECK (document_type IN ('privacy_policy', 'terms_of_use', 'safety_notice')),
    document_version text NOT NULL,
    acknowledged_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
    action_type text NOT NULL
        CHECK (action_type IN ('profile_save', 'request', 'accept')),
    listing_id uuid,
    reservation_id uuid,
    CONSTRAINT help2play_legal_acknowledgements_action_check CHECK (
        (document_type IN ('privacy_policy', 'terms_of_use')
            AND action_type = 'profile_save')
        OR
        (document_type = 'safety_notice'
            AND action_type IN ('request', 'accept'))
    )
);

CREATE UNIQUE INDEX help2play_legal_acknowledgements_consent_uq
    ON public.help2play_legal_acknowledgements
       (user_id, document_type, document_version)
    WHERE document_type IN ('privacy_policy', 'terms_of_use');

COMMENT ON TABLE public.help2play_legal_acknowledgements IS
    'Append-only audit ledger for Help2Play legal consents and action-specific Safety Notice acknowledgements.';

COMMENT ON COLUMN public.help2play_legal_acknowledgements.action_type IS
    'profile_save records Privacy Policy consent and Terms agreement; request/accept records the Safety Notice attestation for that action.';

ALTER TABLE public.help2play_legal_acknowledgements ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.help2play_legal_acknowledgements
    FROM PUBLIC, anon, authenticated;

-- 2. Current-consent predicate.
CREATE OR REPLACE FUNCTION public.has_current_help2play_legal_consents()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
    SELECT
        (SELECT auth.uid()) IS NOT NULL
        AND EXISTS (
            SELECT 1
            FROM public.help2play_legal_acknowledgements a
            WHERE a.user_id = (SELECT auth.uid())
              AND a.document_type = 'privacy_policy'
              AND a.document_version = '1.0'
        )
        AND EXISTS (
            SELECT 1
            FROM public.help2play_legal_acknowledgements a
            WHERE a.user_id = (SELECT auth.uid())
              AND a.document_type = 'terms_of_use'
              AND a.document_version = '1.0'
        );
$function$;

REVOKE ALL ON FUNCTION public.has_current_help2play_legal_consents()
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_current_help2play_legal_consents()
    TO authenticated;

-- 3. Atomic profile save + Privacy Policy consent + Terms agreement.
CREATE OR REPLACE FUNCTION public.save_help2play_profile_with_consents(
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
DECLARE
    v_user_id uuid := (SELECT auth.uid());
    v_first_name text := pg_catalog.btrim(p_first_name);
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF v_first_name IS NULL
       OR pg_catalog.char_length(v_first_name) < 1
       OR pg_catalog.char_length(v_first_name) > 100 THEN
        RAISE EXCEPTION 'A valid first name is required';
    END IF;

    IF p_last_name IS NOT NULL
       AND pg_catalog.char_length(pg_catalog.btrim(p_last_name)) > 100 THEN
        RAISE EXCEPTION 'Last name must be 100 characters or fewer';
    END IF;

    IF p_team IS NOT NULL
       AND pg_catalog.char_length(pg_catalog.btrim(p_team)) > 50 THEN
        RAISE EXCEPTION 'Team must be 50 characters or fewer';
    END IF;

    IF p_phone IS NOT NULL
       AND pg_catalog.char_length(pg_catalog.btrim(p_phone)) > 30 THEN
        RAISE EXCEPTION 'Phone must be 30 characters or fewer';
    END IF;

    IF p_privacy_policy_version IS DISTINCT FROM '1.0'
       OR p_terms_of_use_version IS DISTINCT FROM '1.0' THEN
        RAISE EXCEPTION 'Current Privacy Policy and Terms of Use acceptance is required';
    END IF;

    INSERT INTO public.parent_contacts (
        user_id, first_name, last_name, team, phone
    )
    VALUES (
        v_user_id,
        v_first_name,
        NULLIF(pg_catalog.btrim(p_last_name), ''),
        NULLIF(pg_catalog.btrim(p_team), ''),
        NULLIF(pg_catalog.btrim(p_phone), '')
    )
    ON CONFLICT (user_id)
    DO UPDATE SET
        first_name = EXCLUDED.first_name,
        last_name = EXCLUDED.last_name,
        team = EXCLUDED.team,
        phone = EXCLUDED.phone;

    INSERT INTO public.help2play_legal_acknowledgements (
        user_id, document_type, document_version, action_type
    )
    VALUES
        (v_user_id, 'privacy_policy', '1.0', 'profile_save'),
        (v_user_id, 'terms_of_use', '1.0', 'profile_save')
    ON CONFLICT DO NOTHING;
END;
$function$;

REVOKE ALL ON FUNCTION public.save_help2play_profile_with_consents(
    text, text, text, text, text, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_help2play_profile_with_consents(
    text, text, text, text, text, text
) TO authenticated;

-- 4. New three-argument Request RPC.
-- The existing two-argument RPC is deliberately left untouched for rollout
-- compatibility. The updated frontend must call this three-argument version.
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
        RAISE EXCEPTION 'Current Privacy Policy consent and Terms of Use agreement are required';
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
        RAISE EXCEPTION 'Complete your Help2Play profile before requesting cleats';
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

    SELECT pg_catalog.count(*)::integer
    INTO v_recent_count
    FROM public.cleat_reservations r
    WHERE r.listing_id = p_listing_id
      AND pg_catalog.lower(pg_catalog.btrim(r.requester_email)) = v_email
      AND r.created_at >= pg_catalog.now() - interval '24 hours';

    IF v_recent_count >= 5 THEN
        RAISE EXCEPTION 'Request limit reached: maximum 5 requests per listing per email in 24 hours';
    END IF;

    INSERT INTO public.cleat_reservations (
        listing_id, requester_id, requester_email, message, status
    )
    VALUES (
        p_listing_id, v_requester_id, v_email, p_message, 'pending'
    )
    RETURNING id INTO v_reservation_id;

    IF p_message IS NOT NULL
       AND pg_catalog.length(pg_catalog.btrim(p_message)) > 0 THEN
        INSERT INTO public.cleat_messages (
            reservation_id, sender_id, message_type, message
        )
        VALUES (
            v_reservation_id,
            v_requester_id,
            'conversation',
            pg_catalog.btrim(p_message)
        );
    END IF;

    INSERT INTO public.help2play_legal_acknowledgements (
        user_id, document_type, document_version, action_type,
        listing_id, reservation_id
    )
    VALUES (
        v_requester_id, 'safety_notice', '1.0', 'request',
        p_listing_id, v_reservation_id
    );

    RETURN v_reservation_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_rate_limited_cleat_request(uuid, text, text)
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_rate_limited_cleat_request(uuid, text, text)
    TO authenticated;

-- 5. New three-argument Accept RPC.
-- The existing two-argument RPC is deliberately left untouched for rollout
-- compatibility. The updated frontend must call this three-argument version.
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
            'We''re sorry, but these cleats are no longer available. Please check the other listings.'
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

REVOKE ALL ON FUNCTION public.accept_cleat_request(uuid, text, text)
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_cleat_request(uuid, text, text)
    TO authenticated;

COMMIT;

-- New frontend RPC signatures:
-- save_help2play_profile_with_consents(text,text,text,text,text,text)
-- create_rate_limited_cleat_request(uuid,text,text)
-- accept_cleat_request(uuid,text,text)
-- has_current_help2play_legal_consents() -> boolean