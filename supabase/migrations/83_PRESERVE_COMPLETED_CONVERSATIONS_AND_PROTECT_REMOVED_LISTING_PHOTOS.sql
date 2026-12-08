BEGIN;

-- ============================================================
-- 1. Preserve conversations belonging to completed exchanges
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
          AND auth.uid() IS NOT NULL
          AND (
              r.requester_id = auth.uid()
              OR l.owner_id = auth.uid()
          )
          AND (
              -- Completed exchanges remain accessible.
              r.status = 'completed'

              OR

              -- All other exchanges respect permanent removal.
              (
                  r.restriction_removed_at IS NULL
                  AND l.restriction_removed_at IS NULL
              )
          )
    );
$function$;


-- ============================================================
-- 2. Prevent direct storage access to removed listing photos
-- ============================================================

CREATE POLICY "Restricted account activity hides stored listing photos"
    ON storage.objects
    AS RESTRICTIVE
    FOR SELECT
    TO anon, authenticated
    USING (
        bucket_id <> 'cleat-photos'
        OR EXISTS (
            SELECT 1
            FROM public.listing_photos AS p
            JOIN public.cleat_listings AS l
                ON l.id = p.listing_id
            WHERE p.storage_path = storage.objects.name
              AND l.restriction_removed_at IS NULL
        )
    );

COMMIT;