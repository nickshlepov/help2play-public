-- Help2Play Migration 90
-- Listing photo moderation metadata, publication enforcement, and listing
-- creation protections. Apply only in the coordinated rollout described below.
--
-- IMPORTANT ROLLOUT ORDER:
-- 1. Deploy the server-side photo upload/normalization/Vision implementation
--    and the trusted listing-creation API that calls the RPC below.
-- 2. Apply this migration.
-- 3. Verify upload, replacement, publication, duplicate and rate-limit flows.
-- 4. Only then apply the separately prepared direct-write hardening changes.
-- This migration deliberately does NOT revoke existing browser upload or
-- listing/photo write paths before their server-side replacements are live.
--
-- SafeSearch policy: VERY_UNLIKELY and UNLIKELY are approved. POSSIBLE,
-- LIKELY and VERY_LIKELY are rejected. Vision failures must fail closed in API.
-- Google Vision and image processing are application responsibilities.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Photo moderation state. Existing photos are grandfathered as approved
--    because they were already publicly published before this control existed.
--    New rows default to pending; only the trusted server role may approve.
-- ---------------------------------------------------------------------------
ALTER TABLE public.listing_photos
    ADD COLUMN IF NOT EXISTS moderation_status text NOT NULL DEFAULT 'pending',
    ADD COLUMN IF NOT EXISTS moderation_provider text,
    ADD COLUMN IF NOT EXISTS moderation_result jsonb,
    ADD COLUMN IF NOT EXISTS moderated_at timestamptz,
    ADD COLUMN IF NOT EXISTS processed_mime_type text,
    ADD COLUMN IF NOT EXISTS processed_size_bytes bigint,
    ADD COLUMN IF NOT EXISTS image_width integer,
    ADD COLUMN IF NOT EXISTS image_height integer;

-- Grandfather only rows that existed before this migration.
UPDATE public.listing_photos
SET moderation_status = 'approved',
    moderation_provider = COALESCE(moderation_provider, 'legacy_pre_migration'),
    moderated_at = COALESCE(moderated_at, now())
WHERE moderation_status = 'pending'
  AND moderation_provider IS NULL
  AND moderated_at IS NULL;

ALTER TABLE public.listing_photos
    ADD CONSTRAINT listing_photos_moderation_status_check
    CHECK (moderation_status IN ('pending', 'approved', 'rejected'));

ALTER TABLE public.listing_photos
    ADD CONSTRAINT listing_photos_processed_size_check
    CHECK (processed_size_bytes IS NULL OR processed_size_bytes > 0);

ALTER TABLE public.listing_photos
    ADD CONSTRAINT listing_photos_dimensions_check
    CHECK ((image_width IS NULL OR image_width > 0)
       AND (image_height IS NULL OR image_height > 0));

CREATE INDEX IF NOT EXISTS listing_photos_listing_moderation_idx
    ON public.listing_photos (listing_id, moderation_status);

-- Prevent browser-authenticated clients from self-approving photos. The
-- service-role upload endpoint must explicitly set approved/rejected after
-- Vision processing. Direct legacy inserts become pending and cannot publish.
CREATE OR REPLACE FUNCTION public.enforce_listing_photo_moderation_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
    IF COALESCE(auth.role(), '') <> 'service_role' THEN
        IF TG_OP = 'INSERT' THEN
            NEW.moderation_status := 'pending';
            NEW.moderation_provider := NULL;
            NEW.moderation_result := NULL;
            NEW.moderated_at := NULL;
        ELSIF NEW.moderation_status IS DISTINCT FROM OLD.moderation_status
           OR NEW.moderation_provider IS DISTINCT FROM OLD.moderation_provider
           OR NEW.moderation_result IS DISTINCT FROM OLD.moderation_result
           OR NEW.moderated_at IS DISTINCT FROM OLD.moderated_at THEN
            RAISE EXCEPTION 'Photo moderation can only be changed by the trusted upload service';
        END IF;
    END IF;
    RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS listing_photos_moderation_write_guard ON public.listing_photos;
CREATE TRIGGER listing_photos_moderation_write_guard
BEFORE INSERT OR UPDATE ON public.listing_photos
FOR EACH ROW EXECUTE FUNCTION public.enforce_listing_photo_moderation_write();

-- Restrictive policies prevent any older permissive public policy from
-- exposing unapproved photos. Existing owner policies remain in force.
DROP POLICY IF EXISTS "Public approved photo moderation guard" ON public.listing_photos;
CREATE POLICY "Public approved photo moderation guard"
    ON public.listing_photos
    AS RESTRICTIVE
    FOR SELECT TO anon
    USING (
        moderation_status = 'approved'
        AND EXISTS (
            SELECT 1 FROM public.cleat_listings l
            WHERE l.id = listing_photos.listing_id AND l.status = 'available'
        )
    );

DROP POLICY IF EXISTS "Authenticated approved photo moderation guard" ON public.listing_photos;
CREATE POLICY "Authenticated approved photo moderation guard"
    ON public.listing_photos
    AS RESTRICTIVE
    FOR SELECT TO authenticated
    USING (
        (moderation_status = 'approved' AND EXISTS (
            SELECT 1 FROM public.cleat_listings l
            WHERE l.id = listing_photos.listing_id AND l.status = 'available'
        ))
        OR EXISTS (
            SELECT 1 FROM public.cleat_listings l
            WHERE l.id = listing_photos.listing_id AND l.owner_id = auth.uid()
        )
    );

-- ---------------------------------------------------------------------------
-- 2. Attempt ledger. One row is recorded for every accepted draft-creation
--    attempt, including drafts later abandoned. Actor-level advisory locking
--    serializes concurrent attempts so callers cannot race around the limits.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cleat_listing_creation_attempts (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS cleat_listing_creation_attempts_owner_created_idx
    ON public.cleat_listing_creation_attempts (owner_id, created_at DESC);

ALTER TABLE public.cleat_listing_creation_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.cleat_listing_creation_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.cleat_listing_creation_attempts TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.cleat_listing_creation_attempts_id_seq TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Replace trusted draft creation with atomic limits and same-owner
--    duplicate detection. Normalization collapses whitespace and compares
--    case-insensitively for brand, size, condition and notes.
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

    IF v_attempts_24h >= 5 THEN
        RAISE EXCEPTION 'You have reached the limit of 5 listing attempts in 24 hours. Please try again later.';
    END IF;

    SELECT pg_catalog.count(*) INTO v_attempts_7d
    FROM public.cleat_listing_creation_attempts a
    WHERE a.owner_id = p_actor_id
      AND a.created_at >= pg_catalog.now() - interval '7 days';

    IF v_attempts_7d >= 10 THEN
        RAISE EXCEPTION 'You have reached the limit of 10 listing attempts in 7 days. Please try again later.';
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

-- ---------------------------------------------------------------------------
-- 4. Remove the obsolete club_office handover option from the table check and
--    canonical listing-update function. Existing rows using it must be
--    migrated to weekday_practice before the constraint is replaced.
-- ---------------------------------------------------------------------------
UPDATE public.cleat_listings
SET handover_methods = ARRAY(
    SELECT CASE WHEN method = 'club_office' THEN 'weekday_practice' ELSE method END
    FROM pg_catalog.unnest(handover_methods) AS method
)
WHERE 'club_office' = ANY (handover_methods);

ALTER TABLE public.cleat_listings
    DROP CONSTRAINT IF EXISTS cleat_listings_handover_methods_check;
ALTER TABLE public.cleat_listings
    ADD CONSTRAINT cleat_listings_handover_methods_check
    CHECK (
        pg_catalog.cardinality(handover_methods) >= 1
        AND handover_methods <@ ARRAY['weekday_practice'::text, 'weekend_practice'::text, 'public_place'::text]
    );

CREATE OR REPLACE FUNCTION public.update_cleat_listing (
  p_listing_id uuid,
  p_brand text,
  p_size text,
  p_condition text,
  p_notes text,
  p_handover_methods text[],
  p_message text DEFAULT NULL::text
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
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
    IF p_size IS NULL OR pg_catalog.btrim(p_size) = '' THEN RAISE EXCEPTION 'Size is required'; END IF;
    IF p_condition IS NULL OR p_condition NOT IN ('New', 'Like new', 'Used — good condition') THEN
        RAISE EXCEPTION 'Invalid cleat condition';
    END IF;
    IF p_brand IS NOT NULL AND pg_catalog.length(pg_catalog.btrim(p_brand)) > 100 THEN
        RAISE EXCEPTION 'Brand must be 100 characters or fewer';
    END IF;
    IF p_notes IS NOT NULL AND pg_catalog.length(pg_catalog.btrim(p_notes)) > 250 THEN
        RAISE EXCEPTION 'Notes must be 250 characters or fewer';
    END IF;
    IF p_handover_methods IS NULL
       OR pg_catalog.cardinality(p_handover_methods) < 1
       OR EXISTS (
           SELECT 1 FROM pg_catalog.unnest(p_handover_methods) AS method
           WHERE method IS NULL OR method NOT IN ('weekday_practice', 'weekend_practice', 'public_place')
       )
       OR pg_catalog.cardinality(p_handover_methods) <> (
           SELECT pg_catalog.count(DISTINCT method)::integer
           FROM pg_catalog.unnest(p_handover_methods) AS method
       ) THEN RAISE EXCEPTION 'Invalid handover methods'; END IF;

    SELECT l.owner_id, l.status INTO v_owner_id, v_status
    FROM public.cleat_listings AS l WHERE l.id = p_listing_id FOR UPDATE;
    IF NOT FOUND OR v_owner_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Not authorized'; END IF;
    IF v_status NOT IN ('available', 'reserved') THEN
        RAISE EXCEPTION 'Only available or reserved listings can be edited';
    END IF;

    IF v_status = 'reserved' THEN
        IF p_message IS NULL OR pg_catalog.btrim(p_message) = '' THEN
            RAISE EXCEPTION 'A personal message is required when editing a reserved listing';
        END IF;
        IF pg_catalog.length(pg_catalog.btrim(p_message)) > 500 THEN
            RAISE EXCEPTION 'Personal message must be 500 characters or fewer';
        END IF;
        SELECT pg_catalog.count(*)::integer INTO v_accepted_count
        FROM public.cleat_reservations AS r
        WHERE r.listing_id = p_listing_id AND r.status = 'accepted';
        IF v_accepted_count <> 1 THEN
            RAISE EXCEPTION 'Reserved listing must have exactly one accepted reservation';
        END IF;
        SELECT r.id, r.owner_confirmed_at, r.requester_confirmed_at
        INTO v_reservation_id, v_owner_confirmed_at, v_requester_confirmed_at
        FROM public.cleat_reservations AS r
        WHERE r.listing_id = p_listing_id AND r.status = 'accepted' FOR UPDATE;
        IF v_owner_confirmed_at IS NOT NULL OR v_requester_confirmed_at IS NOT NULL THEN
            RAISE EXCEPTION 'Handover has already been confirmed. The listing cannot be edited';
        END IF;
    END IF;

    UPDATE public.cleat_listings
    SET brand = NULLIF(pg_catalog.btrim(p_brand), ''),
        size = pg_catalog.btrim(p_size), condition = p_condition,
        notes = NULLIF(pg_catalog.btrim(p_notes), ''),
        handover_methods = p_handover_methods, updated_at = pg_catalog.now()
    WHERE id = p_listing_id;

    IF v_status = 'reserved' THEN
        INSERT INTO public.cleat_messages (reservation_id, sender_id, message_type, message)
        VALUES (v_reservation_id, auth.uid(), 'conversation', pg_catalog.btrim(p_message));
    END IF;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 5. Publication requires at least one approved photo with a live Storage
--    object. This is the final database enforcement point.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.publish_cleat_listing(p_listing_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_owner_id uuid;
    v_status text;
    v_photo_count bigint;
BEGIN
    SELECT l.owner_id, l.status INTO v_owner_id, v_status
    FROM public.cleat_listings l WHERE l.id = p_listing_id FOR UPDATE;
    IF NOT FOUND OR v_owner_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Not authorized'; END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.parent_contacts pc
        WHERE pc.user_id = v_owner_id AND pg_catalog.length(pg_catalog.btrim(pc.first_name)) > 0
    ) THEN RAISE EXCEPTION 'Complete your Help2Play profile before publishing a listing'; END IF;
    IF v_status <> 'draft' THEN RAISE EXCEPTION 'Only draft listings can be published'; END IF;

    SELECT count(*) INTO v_photo_count
    FROM public.listing_photos p
    JOIN storage.objects o ON o.bucket_id = 'cleat-photos' AND o.name = p.storage_path
    WHERE p.listing_id = p_listing_id
      AND p.moderation_status = 'approved';
    IF v_photo_count < 1 THEN
        RAISE EXCEPTION 'At least one approved photo is required before publishing';
    END IF;

    UPDATE public.cleat_listings SET status = 'available' WHERE id = p_listing_id;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.publish_cleat_listing(uuid) TO authenticated;

COMMIT;
