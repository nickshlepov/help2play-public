-- Help2Play account deletion preparation.
-- Runs application-table anonymization in one privileged transaction
-- before the server deletes the Auth user.

BEGIN;

CREATE OR REPLACE FUNCTION public.prepare_help2play_account_deletion(
    p_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
    v_listing_count integer := 0;
    v_photo_count integer := 0;
    v_reservation_count integer := 0;
    v_message_count integer := 0;
    v_decision_count integer := 0;
BEGIN
    IF p_user_id IS NULL THEN
        RAISE EXCEPTION 'A user ID is required.' USING ERRCODE = '22023';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(p_user_id::text, 93)
    );

    PERFORM 1
      FROM auth.users AS u
     WHERE u.id = p_user_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The account no longer exists.' USING ERRCODE = 'P0002';
    END IF;

    -- Administrator accounts cannot use self-service deletion.
    IF EXISTS (
        SELECT 1 FROM public.help2play_admin_users a
         WHERE a.user_id = p_user_id
    ) THEN
        RAISE EXCEPTION 'Administrator accounts cannot be deleted through self-service.'
            USING ERRCODE = '42501';
    END IF;

    -- Preserve historical administrator identities.
    IF EXISTS (
        SELECT 1 FROM public.help2play_moderation_decisions d
         WHERE d.admin_user_id = p_user_id
    ) OR EXISTS (
        SELECT 1 FROM public.help2play_moderation_message_evidence e
         WHERE e.removed_by = p_user_id
    ) THEN
        RAISE EXCEPTION 'Accounts with administrator history cannot be deleted through self-service.'
            USING ERRCODE = '42501';
    END IF;

    -- Suspended or banned accounts require operator assistance.
    IF EXISTS (
        SELECT 1 FROM auth.users u
         WHERE u.id = p_user_id
           AND u.banned_until IS NOT NULL
           AND u.banned_until > pg_catalog.statement_timestamp()
    ) THEN
        RAISE EXCEPTION 'Restricted accounts cannot be deleted through self-service.'
            USING ERRCODE = '42501';
    END IF;

    -- Preserve permanent referral attribution.
    IF EXISTS (
        SELECT 1 FROM public.user_referrals r
         WHERE r.referrer_user_id = p_user_id
    ) THEN
        RAISE EXCEPTION 'This account has referral records that require operator assistance.'
            USING ERRCODE = '23503';
    END IF;

    -- Do not abandon an accepted exchange before either participant
    -- confirms the handover.
    IF EXISTS (
        SELECT 1
          FROM public.cleat_reservations r
          LEFT JOIN public.cleat_listings l ON l.id = r.listing_id
         WHERE r.status = 'accepted'
           AND r.owner_confirmed_at IS NULL
           AND r.requester_confirmed_at IS NULL
           AND (r.requester_id = p_user_id OR l.owner_id = p_user_id)
    ) THEN
        RAISE EXCEPTION 'An accepted exchange is awaiting handover confirmation.'
            USING ERRCODE = '23514';
    END IF;

    -- Queue listing photos before removing their metadata.
    INSERT INTO public.listing_photo_cleanup_queue (
        bucket_id,
        object_path,
        listing_id
    )
    SELECT
        'cleat-photos',
        p.storage_path,
        p.listing_id
      FROM public.listing_photos p
      JOIN public.cleat_listings l ON l.id = p.listing_id
     WHERE l.owner_id = p_user_id
    ON CONFLICT (bucket_id, object_path) DO NOTHING;

    DELETE FROM public.listing_photos p
     USING public.cleat_listings l
     WHERE l.id = p.listing_id
       AND l.owner_id = p_user_id;
    GET DIAGNOSTICS v_photo_count = ROW_COUNT;

    -- Remove listing free text and withdraw active listings.
    UPDATE public.cleat_listings
       SET notes = NULL,
           status = CASE
               WHEN status IN ('draft', 'available') THEN 'withdrawn'
               ELSE status
           END
     WHERE owner_id = p_user_id;
    GET DIAGNOSTICS v_listing_count = ROW_COUNT;

    -- Invalidate outstanding action links.
    DELETE FROM public.request_action_tokens t
     USING public.cleat_reservations r
     LEFT JOIN public.cleat_listings l ON l.id = r.listing_id
     WHERE t.reservation_id = r.id
       AND (r.requester_id = p_user_id OR l.owner_id = p_user_id);

    -- Remove personal details supplied by the departing requester.
    UPDATE public.cleat_reservations
       SET requester_email = NULL,
           message = NULL
     WHERE requester_id = p_user_id;
    GET DIAGNOSTICS v_reservation_count = ROW_COUNT;

    -- Retain conversation structure, replacing the departing member's
    -- authored messages with the standard placeholder.
    UPDATE public.cleat_messages
       SET message = 'Message removed'
     WHERE sender_id = p_user_id
       AND message_type = 'conversation';
    GET DIAGNOSTICS v_message_count = ROW_COUNT;

    -- Preserve moderation decisions while anonymizing their target.
    UPDATE public.help2play_moderation_decisions
       SET target_user_id = NULL
     WHERE target_user_id = p_user_id;
    GET DIAGNOSTICS v_decision_count = ROW_COUNT;

    RETURN pg_catalog.jsonb_build_object(
        'listings_anonymized', v_listing_count,
        'photos_queued_and_removed', v_photo_count,
        'requester_records_anonymized', v_reservation_count,
        'messages_replaced', v_message_count,
        'moderation_decisions_anonymized', v_decision_count
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.prepare_help2play_account_deletion(uuid)
    FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.prepare_help2play_account_deletion(uuid)
    TO service_role;

COMMENT ON FUNCTION public.prepare_help2play_account_deletion(uuid) IS
    'Atomically anonymizes a member’s Help2Play application data and queues their listing photos before the server deletes the Auth user. Service-role only.';

COMMIT;