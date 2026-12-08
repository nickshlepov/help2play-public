-- 77_CREATE_HELP2PLAY_REPORTING_AND_ADMIN_FOUNDATION
-- Additive foundation for private reporting, explicit administrator assignment,
-- moderation auto-hide events, and append-only administrator audit records.
--
-- This migration deliberately does not change the existing exchange lifecycle.
-- It does not assign an administrator: the authorised account must be added
-- explicitly by UUID after deployment.

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Remove unnecessary elevated privileges from existing tables
-- ---------------------------------------------------------------------------

-- Application roles do not need table maintenance, foreign-key creation,
-- trigger creation, or TRUNCATE privileges. Ordinary SELECT/INSERT/UPDATE/
-- DELETE grants and all RLS policies are left unchanged.
REVOKE MAINTAIN, REFERENCES, TRIGGER, TRUNCATE
    ON ALL TABLES IN SCHEMA public
    FROM anon, authenticated, service_role;

-- Default privileges owned by Supabase-managed roles are intentionally left
-- unchanged. The migration role does not necessarily have authority to alter
-- another role's defaults; explicit grants on the new tables below provide
-- the required protection without changing platform-wide defaults.

-- ---------------------------------------------------------------------------
-- 1. Explicit administrator assignment
-- ---------------------------------------------------------------------------

CREATE TABLE public.help2play_admin_users (
    user_id uuid PRIMARY KEY
        REFERENCES auth.users (id) ON DELETE RESTRICT,
    granted_at timestamptz NOT NULL DEFAULT now(),
    granted_by uuid
        REFERENCES auth.users (id) ON DELETE SET NULL
);

COMMENT ON TABLE public.help2play_admin_users IS
    'Explicit administrator assignments. Never grant administrator access by email address alone.';

ALTER TABLE public.help2play_admin_users ENABLE ROW LEVEL SECURITY;

-- No browser role can inspect or change administrator assignments.
REVOKE ALL ON TABLE public.help2play_admin_users
    FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.help2play_admin_users TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Reports
-- ---------------------------------------------------------------------------

CREATE TABLE public.help2play_reports (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    reporter_id uuid
        REFERENCES auth.users (id) ON DELETE SET NULL,
    target_type text NOT NULL
        CHECK (target_type IN ('listing', 'photo', 'user', 'request', 'message')),
    target_id uuid NOT NULL,
    listing_id uuid
        REFERENCES public.cleat_listings (id) ON DELETE SET NULL,
    reason text NOT NULL
        CHECK (reason IN (
            'inappropriate_content',
            'sale_or_payment',
            'contact_details',
            'impersonation',
            'harassment',
            'safety_concern',
            'other'
        )),
    note text
        CHECK (note IS NULL OR char_length(note) <= 1000),
    status text NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'reviewing', 'actioned', 'dismissed')),
    created_at timestamptz NOT NULL DEFAULT now(),
    reviewed_at timestamptz,
    reviewed_by uuid
        REFERENCES auth.users (id) ON DELETE SET NULL,
    resolution_note text
        CHECK (resolution_note IS NULL OR char_length(resolution_note) <= 1000)
);

COMMENT ON TABLE public.help2play_reports IS
    'Private user reports. Reporter identity and report contents are not exposed to ordinary users.';

CREATE UNIQUE INDEX help2play_reports_one_per_reporter_target
    ON public.help2play_reports (reporter_id, target_type, target_id)
    WHERE reporter_id IS NOT NULL;

CREATE INDEX help2play_reports_open_queue
    ON public.help2play_reports (created_at DESC)
    WHERE status IN ('open', 'reviewing');

CREATE INDEX help2play_reports_listing
    ON public.help2play_reports (listing_id, created_at DESC)
    WHERE listing_id IS NOT NULL;

ALTER TABLE public.help2play_reports ENABLE ROW LEVEL SECURITY;

-- Reports are submitted through the validated RPC below and read/managed only
-- by the server-side administrative client.
REVOKE ALL ON TABLE public.help2play_reports
    FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.help2play_reports TO service_role;
GRANT UPDATE (status, reviewed_at, reviewed_by, resolution_note)
    ON TABLE public.help2play_reports TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Moderation state without changing the listing lifecycle
-- ---------------------------------------------------------------------------

ALTER TABLE public.cleat_listings
    ADD COLUMN moderation_hidden_at timestamptz;

COMMENT ON COLUMN public.cleat_listings.moderation_hidden_at IS
    'When set, the listing is temporarily hidden from other users pending operator review. Does not alter listing status or exchange lifecycle.';

-- Restrictive policies combine with existing permissive listing/photo policies.
-- Owners retain access to their own hidden listing and photos; everyone else
-- loses public SELECT access while the listing is under review.
CREATE POLICY "Moderation hides listings from non-owners"
    ON public.cleat_listings
    AS RESTRICTIVE
    FOR SELECT
    TO anon, authenticated
    USING (
        moderation_hidden_at IS NULL
        OR owner_id = (SELECT auth.uid())
    );

CREATE POLICY "Moderation hides photos from non-owners"
    ON public.listing_photos
    AS RESTRICTIVE
    FOR SELECT
    TO anon, authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.cleat_listings AS l
            WHERE l.id = listing_photos.listing_id
              AND (
                  l.moderation_hidden_at IS NULL
                  OR l.owner_id = (SELECT auth.uid())
              )
        )
    );

-- ---------------------------------------------------------------------------
-- 4. Operator notification queue
-- ---------------------------------------------------------------------------

CREATE TABLE public.help2play_admin_notifications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_type text NOT NULL
        CHECK (event_type IN ('listing_auto_hidden')),
    listing_id uuid NOT NULL
        REFERENCES public.cleat_listings (id) ON DELETE CASCADE,
    triggering_report_id uuid
        REFERENCES public.help2play_reports (id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    read_at timestamptz
);

ALTER TABLE public.help2play_admin_notifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.help2play_admin_notifications
    FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.help2play_admin_notifications TO service_role;
GRANT UPDATE (read_at)
    ON TABLE public.help2play_admin_notifications TO service_role;

-- ---------------------------------------------------------------------------
-- 5. Append-only administrator audit log
-- ---------------------------------------------------------------------------

CREATE TABLE public.help2play_admin_audit_log (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_user_id uuid
        REFERENCES auth.users (id) ON DELETE SET NULL,
    action text NOT NULL
        CHECK (char_length(btrim(action)) BETWEEN 1 AND 100),
    target_type text NOT NULL
        CHECK (char_length(btrim(target_type)) BETWEEN 1 AND 50),
    target_id uuid,
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX help2play_admin_audit_log_created_at
    ON public.help2play_admin_audit_log (created_at DESC);

CREATE INDEX help2play_admin_audit_log_target
    ON public.help2play_admin_audit_log (target_type, target_id, created_at DESC);

ALTER TABLE public.help2play_admin_audit_log ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.help2play_admin_audit_log
    FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON TABLE public.help2play_admin_audit_log TO service_role;

CREATE OR REPLACE FUNCTION public.prevent_help2play_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
    RAISE EXCEPTION 'Help2Play administrator audit records are append-only.'
        USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_help2play_audit_log_mutation()
    FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER help2play_admin_audit_log_append_only
    BEFORE UPDATE OR DELETE ON public.help2play_admin_audit_log
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_help2play_audit_log_mutation();

-- ---------------------------------------------------------------------------
-- 6. Validated report submission
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.submit_help2play_report(
    p_target_type text,
    p_target_id uuid,
    p_reason text,
    p_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
    v_reporter_id uuid := auth.uid();
    v_listing_id uuid;
    v_owner_id uuid;
    v_requester_id uuid;
    v_sender_id uuid;
    v_report_id uuid;
BEGIN
    IF v_reporter_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.'
            USING ERRCODE = '28000';
    END IF;

    IF p_target_type IS NULL OR p_target_type NOT IN ('listing', 'photo', 'user', 'request', 'message') THEN
        RAISE EXCEPTION 'Invalid report target.'
            USING ERRCODE = '22023';
    END IF;

    IF p_reason IS NULL OR p_reason NOT IN (
        'inappropriate_content',
        'sale_or_payment',
        'contact_details',
        'impersonation',
        'harassment',
        'safety_concern',
        'other'
    ) THEN
        RAISE EXCEPTION 'Invalid report reason.'
            USING ERRCODE = '22023';
    END IF;

    IF p_target_id IS NULL THEN
        RAISE EXCEPTION 'A report target is required.'
            USING ERRCODE = '22023';
    END IF;

    IF p_note IS NOT NULL AND char_length(p_note) > 1000 THEN
        RAISE EXCEPTION 'Report note is too long.'
            USING ERRCODE = '22023';
    END IF;

    CASE p_target_type
        WHEN 'listing' THEN
            SELECT l.id, l.owner_id
              INTO v_listing_id, v_owner_id
              FROM public.cleat_listings AS l
             WHERE l.id = p_target_id;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'Listing not found.'
                    USING ERRCODE = 'P0002';
            END IF;

            IF v_owner_id = v_reporter_id THEN
                RAISE EXCEPTION 'You cannot report your own listing.'
                    USING ERRCODE = '42501';
            END IF;

        WHEN 'photo' THEN
            SELECT lp.listing_id, l.owner_id
              INTO v_listing_id, v_owner_id
              FROM public.listing_photos AS lp
              JOIN public.cleat_listings AS l ON l.id = lp.listing_id
             WHERE lp.id = p_target_id;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'Photo not found.'
                    USING ERRCODE = 'P0002';
            END IF;

            IF v_owner_id = v_reporter_id THEN
                RAISE EXCEPTION 'You cannot report your own photo.'
                    USING ERRCODE = '42501';
            END IF;

        WHEN 'request' THEN
            SELECT r.listing_id, l.owner_id, r.requester_id
              INTO v_listing_id, v_owner_id, v_requester_id
              FROM public.cleat_reservations AS r
              JOIN public.cleat_listings AS l ON l.id = r.listing_id
             WHERE r.id = p_target_id;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'Request not found.'
                    USING ERRCODE = 'P0002';
            END IF;

            IF v_reporter_id <> v_owner_id
               AND v_reporter_id <> v_requester_id THEN
                RAISE EXCEPTION 'You are not a participant in this request.'
                    USING ERRCODE = '42501';
            END IF;

        WHEN 'message' THEN
            SELECT r.listing_id, l.owner_id, r.requester_id, m.sender_id
              INTO v_listing_id, v_owner_id, v_requester_id, v_sender_id
              FROM public.cleat_messages AS m
              JOIN public.cleat_reservations AS r ON r.id = m.reservation_id
              JOIN public.cleat_listings AS l ON l.id = r.listing_id
             WHERE m.id = p_target_id
               AND m.message_type = 'conversation';

            IF NOT FOUND THEN
                RAISE EXCEPTION 'Message not found.'
                    USING ERRCODE = 'P0002';
            END IF;

            IF (v_reporter_id <> v_owner_id
                AND v_reporter_id <> v_requester_id)
               OR v_sender_id IS NULL
               OR v_sender_id = v_reporter_id THEN
                RAISE EXCEPTION 'You cannot report this message.'
                    USING ERRCODE = '42501';
            END IF;

        WHEN 'user' THEN
            IF p_target_id = v_reporter_id THEN
                RAISE EXCEPTION 'You cannot report yourself.'
                    USING ERRCODE = '42501';
            END IF;

            IF NOT EXISTS (
                SELECT 1
                  FROM auth.users AS u
                 WHERE u.id = p_target_id
            ) THEN
                RAISE EXCEPTION 'User not found.'
                    USING ERRCODE = 'P0002';
            END IF;

            SELECT r.listing_id
              INTO v_listing_id
              FROM public.cleat_reservations AS r
              JOIN public.cleat_listings AS l ON l.id = r.listing_id
             WHERE (
                    (r.requester_id = v_reporter_id AND l.owner_id = p_target_id)
                    OR
                    (l.owner_id = v_reporter_id AND r.requester_id = p_target_id)
                   )
             ORDER BY r.created_at DESC
             LIMIT 1;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'You can report only a user connected to one of your exchanges.'
                    USING ERRCODE = '42501';
            END IF;
    END CASE;

    INSERT INTO public.help2play_reports (
        reporter_id,
        target_type,
        target_id,
        listing_id,
        reason,
        note
    )
    VALUES (
        v_reporter_id,
        p_target_type,
        p_target_id,
        v_listing_id,
        p_reason,
        NULLIF(btrim(p_note), '')
    )
    RETURNING id INTO v_report_id;

    RETURN v_report_id;

EXCEPTION
    WHEN unique_violation THEN
        RAISE EXCEPTION 'You have already reported this item.'
            USING ERRCODE = '23505';
END;
$$;

REVOKE ALL ON FUNCTION public.submit_help2play_report(text, uuid, text, text)
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_help2play_report(text, uuid, text, text)
    TO authenticated;

-- ---------------------------------------------------------------------------
-- 7. Auto-hide after reports from three distinct established accounts
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.auto_hide_help2play_listing_after_reports()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_distinct_established_reporters integer;
    v_rows_updated integer;
BEGIN
    -- Only listing and photo reports contribute to listing auto-hide.
    IF NEW.listing_id IS NULL
       OR NEW.target_type NOT IN ('listing', 'photo')
       OR NEW.reporter_id IS NULL THEN
        RETURN NEW;
    END IF;

    -- A completed parent_contacts profile is the pilot's definition of an
    -- established account for this threshold.
    SELECT count(DISTINCT r.reporter_id)
      INTO v_distinct_established_reporters
      FROM public.help2play_reports AS r
      JOIN public.parent_contacts AS pc
        ON pc.user_id = r.reporter_id
     WHERE r.listing_id = NEW.listing_id
       AND r.target_type IN ('listing', 'photo')
       AND r.reporter_id IS NOT NULL;

    IF v_distinct_established_reporters >= 3 THEN
        UPDATE public.cleat_listings
           SET moderation_hidden_at = COALESCE(moderation_hidden_at, now())
         WHERE id = NEW.listing_id
           AND moderation_hidden_at IS NULL;

        GET DIAGNOSTICS v_rows_updated = ROW_COUNT;

        IF v_rows_updated > 0 THEN
            INSERT INTO public.help2play_admin_notifications (
                event_type,
                listing_id,
                triggering_report_id
            )
            VALUES (
                'listing_auto_hidden',
                NEW.listing_id,
                NEW.id
            );
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.auto_hide_help2play_listing_after_reports()
    FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER help2play_reports_auto_hide_listing
    AFTER INSERT ON public.help2play_reports
    FOR EACH ROW
    EXECUTE FUNCTION public.auto_hide_help2play_listing_after_reports();

COMMIT;
