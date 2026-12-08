BEGIN;

-- ============================================================
-- 1. Permanent visibility-removal markers
-- ============================================================

ALTER TABLE public.cleat_listings
    ADD COLUMN restriction_removed_at timestamptz;

COMMENT ON COLUMN public.cleat_listings.restriction_removed_at IS
    'Permanent user-facing visibility removal following account restriction. Independent of current restriction status; never cleared automatically.';

ALTER TABLE public.cleat_reservations
    ADD COLUMN restriction_removed_at timestamptz;

COMMENT ON COLUMN public.cleat_reservations.restriction_removed_at IS
    'Permanent user-facing visibility removal following account restriction. Applies to both participants; completed reservations are preserved.';


-- ============================================================
-- 2. Enforce listing visibility
-- ============================================================

CREATE POLICY "Restricted account activity hides listings"
    ON public.cleat_listings
    AS RESTRICTIVE
    FOR SELECT
    TO anon, authenticated
    USING (restriction_removed_at IS NULL);


-- Photos must follow the permanent listing removal marker too.

CREATE POLICY "Restricted account activity hides listing photos"
    ON public.listing_photos
    AS RESTRICTIVE
    FOR SELECT
    TO anon, authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.cleat_listings AS l
            WHERE l.id = listing_photos.listing_id
              AND l.restriction_removed_at IS NULL
        )
    );


-- ============================================================
-- 3. Enforce reservation visibility for both participants
-- ============================================================

CREATE POLICY "Restricted account activity hides reservations"
    ON public.cleat_reservations
    AS RESTRICTIVE
    FOR SELECT
    TO authenticated
    USING (restriction_removed_at IS NULL);


-- ============================================================
-- 4. Enforce conversation visibility
-- ============================================================

CREATE OR REPLACE FUNCTION public.is_cleat_message_participant (
    p_reservation_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM public.cleat_reservations AS r
        JOIN public.cleat_listings AS l
            ON l.id = r.listing_id
        WHERE r.id = p_reservation_id
          AND r.restriction_removed_at IS NULL
          AND l.restriction_removed_at IS NULL
          AND auth.uid() IS NOT NULL
          AND (
              r.requester_id = auth.uid()
              OR l.owner_id = auth.uid()
          )
    );
$function$;

REVOKE ALL ON FUNCTION public.is_cleat_message_participant(uuid)
    FROM PUBLIC, anon, service_role;

GRANT EXECUTE ON FUNCTION public.is_cleat_message_participant(uuid)
    TO authenticated;


-- ============================================================
-- 5. Atomic removal operation for restricted accounts
-- ============================================================

CREATE OR REPLACE FUNCTION public.admin_remove_restricted_account_activity(
    p_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
    v_listings_removed integer := 0;
    v_reservations_removed integer := 0;
BEGIN
    IF p_user_id IS NULL THEN
        RAISE EXCEPTION 'A target user ID is required.'
            USING ERRCODE = '22023';
    END IF;

    -- Permanently remove the user's active listings.
    UPDATE public.cleat_listings
       SET restriction_removed_at = COALESCE(restriction_removed_at, now())
     WHERE owner_id = p_user_id
       AND status IN ('available', 'reserved')
       AND restriction_removed_at IS NULL;

    GET DIAGNOSTICS v_listings_removed = ROW_COUNT;

    -- Permanently remove every non-completed request involving the user.
    -- This covers both requests made by the user and requests received
    -- against listings owned by the user.
    UPDATE public.cleat_reservations AS r
       SET restriction_removed_at = COALESCE(r.restriction_removed_at, now())
      FROM public.cleat_listings AS l
     WHERE l.id = r.listing_id
       AND r.status <> 'completed'
       AND r.restriction_removed_at IS NULL
       AND (
           r.requester_id = p_user_id
           OR l.owner_id = p_user_id
       );

    GET DIAGNOSTICS v_reservations_removed = ROW_COUNT;

    RETURN jsonb_build_object(
        'user_id', p_user_id,
        'listings_removed', v_listings_removed,
        'reservations_removed', v_reservations_removed
    );
END;
$function$;

REVOKE ALL ON FUNCTION
    public.admin_remove_restricted_account_activity(uuid)
    FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.admin_remove_restricted_account_activity(uuid)
    TO service_role;


COMMIT;