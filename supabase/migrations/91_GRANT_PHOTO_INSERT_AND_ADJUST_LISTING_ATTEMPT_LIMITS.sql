-- Help2Play Migration 91
-- Grant trusted photo insertion and adjust listing creation attempt limits.

BEGIN;

-- The server-side Vision endpoint uses the Supabase service-role client to
-- insert approved photo metadata after successful moderation.
GRANT INSERT ON TABLE public.listing_photos TO service_role;

-- Increase account limits while preserving atomic locking, duplicate checks,
-- attempt recording, validation, function security and execution grants.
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
    v_attempts_24h bigint;
    v_attempts_7d bigint;
    v_brand text;
    v_size text;
    v_condition text;
    v_notes text;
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
               OR method NOT IN ('weekday_practice', 'weekend_practice', 'public_place')
       )
       OR pg_catalog.cardinality(p_handover_methods) <> (
            SELECT pg_catalog.count(DISTINCT method)::integer
            FROM pg_catalog.unnest(p_handover_methods) AS method
       ) THEN
        RAISE EXCEPTION 'Invalid handover methods';
    END IF;

    v_brand := pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(p_brand, '')), '\s+', ' ', 'g'));
    v_size := pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(p_size), '\s+', ' ', 'g'));
    v_condition := pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(p_condition), '\s+', ' ', 'g'));
    v_notes := pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(p_notes, '')), '\s+', ' ', 'g'));

    -- Serialize all creation attempts for this account.
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor_id::text, 90));

    SELECT pg_catalog.count(*) INTO v_attempts_24h
    FROM public.cleat_listing_creation_attempts a
    WHERE a.owner_id = p_actor_id
      AND a.created_at >= pg_catalog.now() - interval '24 hours';

    IF v_attempts_24h >= 10 THEN
        RAISE EXCEPTION 'You have reached the limit of 10 listing attempts in 24 hours. Please try again later.';
    END IF;

    SELECT pg_catalog.count(*) INTO v_attempts_7d
    FROM public.cleat_listing_creation_attempts a
    WHERE a.owner_id = p_actor_id
      AND a.created_at >= pg_catalog.now() - interval '7 days';

    IF v_attempts_7d >= 30 THEN
        RAISE EXCEPTION 'You have reached the limit of 30 listing attempts in 7 days. Please try again later.';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.cleat_listings l
        WHERE l.owner_id = p_actor_id
          AND l.status IN ('draft', 'available', 'reserved')
          AND pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(l.brand, '')), '\s+', ' ', 'g')) = v_brand
          AND pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(l.size), '\s+', ' ', 'g')) = v_size
          AND pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(l.condition), '\s+', ' ', 'g')) = v_condition
          AND pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(l.notes, '')), '\s+', ' ', 'g')) = v_notes
    ) THEN
        RAISE EXCEPTION 'You already have an identical active listing. You can create another once the existing listing is withdrawn or completed.';
    END IF;

    -- Record the attempt in the same transaction as draft creation. If the
    -- transaction rolls back, neither record is retained.
    INSERT INTO public.cleat_listing_creation_attempts (owner_id)
    VALUES (p_actor_id);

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


REVOKE ALL ON FUNCTION public.trusted_create_cleat_listing_draft(uuid, text, text, text, text, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trusted_create_cleat_listing_draft(uuid, text, text, text, text, text[]) TO service_role;

COMMIT;
