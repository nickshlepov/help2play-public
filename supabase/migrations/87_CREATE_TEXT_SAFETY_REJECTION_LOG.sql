-- Help2Play Migration 87
-- Text Safety v1.2: minimal rejection log and automatic 90-day retention.
--
-- This migration deliberately does NOT change existing user write permissions
-- or RPC execution grants. Those changes must be coordinated with the trusted
-- server-side validation routes in the application patch.

BEGIN;

CREATE TABLE IF NOT EXISTS public.help2play_text_safety_rejections (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    rejection_category text NOT NULL,
    affected_field text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT help2play_text_safety_rejections_category_check
        CHECK (rejection_category IN (
            'identity',
            'inappropriate_content',
            'commercial_payment',
            'contact_details'
        )),

    CONSTRAINT help2play_text_safety_rejections_field_check
        CHECK (affected_field IN (
            'first_name',
            'last_name',
            'team',
            'listing_brand',
            'listing_description',
            'request_message'
        ))
);

COMMENT ON TABLE public.help2play_text_safety_rejections IS
    'Minimal Text Safety v1.2 rejection metadata. Rejected text is never stored.';

COMMENT ON COLUMN public.help2play_text_safety_rejections.rejection_category IS
    'Coarse rejection category only; do not store matched terms or submitted text.';

COMMENT ON COLUMN public.help2play_text_safety_rejections.affected_field IS
    'One of the six fields covered by Text Safety v1.2.';

ALTER TABLE public.help2play_text_safety_rejections
    ENABLE ROW LEVEL SECURITY;

-- No access for anon or authenticated users. Trusted server-side operations
-- using service_role may write/read this table; no client-facing policy exists.
REVOKE ALL ON TABLE public.help2play_text_safety_rejections
    FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.help2play_text_safety_rejections
    TO service_role;

REVOKE ALL ON SEQUENCE public.help2play_text_safety_rejections_id_seq
    FROM PUBLIC, anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.help2play_text_safety_rejections_id_seq
    TO service_role;

-- Daily cleanup. Keep only the most recent 90 days of rejection metadata.
-- Re-running this migration replaces the named job rather than duplicating it.
SELECT cron.schedule(
    'help2play-text-safety-rejection-retention',
    '17 3 * * *',
    $job$
        DELETE FROM public.help2play_text_safety_rejections
        WHERE created_at < now() - interval '90 days';
    $job$
);

COMMIT;
