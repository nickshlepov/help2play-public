-- ============================================================================
-- 76_CREATE_PERSONAL_INVITATION_SYSTEM.sql
--
-- Help2Play personal invitation and referral attribution.
--
-- Features:
--   1. Permanent personal invitation codes for all existing and new users.
--   2. Unique visitor tracking without storing personal visitor information.
--   3. Permanent, immutable referral attribution.
--   4. Automatic code generation and referral attribution on auth.users INSERT.
--   5. Controlled public RPC for recording invitation visits.
--
-- Application handoff:
--   Pass the invitation code through Supabase OTP signup metadata using:
--   options.data.help2play_invitation_code
--
-- Existing authentication and profile functions remain unchanged.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. INVITATION CODE SEQUENCE
-- ============================================================================

CREATE SEQUENCE public.help2play_invitation_code_seq
    AS bigint
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    NO CYCLE;

REVOKE ALL ON SEQUENCE public.help2play_invitation_code_seq
    FROM PUBLIC, anon, authenticated;


-- ============================================================================
-- 2. PERMANENT PERSONAL INVITATION CODES
-- ============================================================================

CREATE TABLE public.user_invitation_codes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id uuid NOT NULL UNIQUE
        REFERENCES auth.users (id) ON DELETE CASCADE,

    code text NOT NULL UNIQUE,

    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT user_invitation_codes_code_format
        CHECK (code ~ '^A[0-9]{5,}$'),

    CONSTRAINT user_invitation_codes_id_user_unique
        UNIQUE (id, user_id)
);

ALTER TABLE public.user_invitation_codes
    ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.user_invitation_codes
    FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.user_invitation_codes
    TO authenticated;

CREATE POLICY "Users can read their own invitation code"
    ON public.user_invitation_codes
    FOR SELECT
    TO authenticated
    USING (user_id = (SELECT auth.uid()));


-- Generate permanent invitation codes for existing accounts.
-- nextval() generates a distinct code for every user.

INSERT INTO public.user_invitation_codes (
    user_id,
    code
)
SELECT
    u.id,
    'A' || pg_catalog.lpad(
        pg_catalog.nextval(
            'public.help2play_invitation_code_seq'::regclass
        )::text,
        5,
        '0'
    )
FROM auth.users AS u
ORDER BY u.created_at, u.id;

-- ============================================================================
-- 3. INVITATION VISIT TRACKING
-- ============================================================================

CREATE TABLE public.invitation_visits (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    invitation_code_id uuid NOT NULL
        REFERENCES public.user_invitation_codes (id)
        ON DELETE CASCADE,

    visitor_token uuid NOT NULL,

    visit_count integer NOT NULL DEFAULT 1,

    first_visited_at timestamptz NOT NULL DEFAULT now(),

    last_visited_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT invitation_visits_positive_count
        CHECK (visit_count >= 1),

    CONSTRAINT invitation_visits_unique_visitor
        UNIQUE (invitation_code_id, visitor_token)
);

CREATE INDEX invitation_visits_code_id_idx
    ON public.invitation_visits (invitation_code_id);

ALTER TABLE public.invitation_visits
    ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.invitation_visits
    FROM PUBLIC, anon, authenticated;


-- ============================================================================
-- 4. CONTROLLED VISIT-RECORDING FUNCTION
-- ============================================================================

CREATE OR REPLACE FUNCTION public.record_help2play_invitation_visit(
    p_code text,
    p_visitor_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_invitation_code_id uuid;
    v_code text;
BEGIN

    IF p_code IS NULL OR p_visitor_token IS NULL THEN
        RETURN false;
    END IF;

    v_code := pg_catalog.upper(pg_catalog.btrim(p_code));

    IF pg_catalog.char_length(v_code) > 32
       OR v_code !~ '^A[0-9]{5,}$' THEN
        RETURN false;
    END IF;

    SELECT c.id
    INTO v_invitation_code_id
    FROM public.user_invitation_codes AS c
    WHERE c.code = v_code;

    IF v_invitation_code_id IS NULL THEN
        RETURN false;
    END IF;

    INSERT INTO public.invitation_visits AS existing_visit (
        invitation_code_id,
        visitor_token
    )
    VALUES (
        v_invitation_code_id,
        p_visitor_token
    )
    ON CONFLICT (invitation_code_id, visitor_token)
    DO UPDATE SET
        visit_count = existing_visit.visit_count + 1,
        last_visited_at = pg_catalog.now();

    RETURN true;

END;
$function$;

REVOKE ALL ON FUNCTION public.record_help2play_invitation_visit(text, uuid)
    FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.record_help2play_invitation_visit(text, uuid)
    TO anon, authenticated;


-- ============================================================================
-- 5. PERMANENT REFERRAL ATTRIBUTION
-- ============================================================================

CREATE TABLE public.user_referrals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    referred_user_id uuid NOT NULL UNIQUE
        REFERENCES auth.users (id) ON DELETE CASCADE,

    referrer_user_id uuid NOT NULL
        REFERENCES auth.users (id) ON DELETE RESTRICT,

    invitation_code_id uuid NOT NULL,

    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT user_referrals_no_self_referral
        CHECK (referred_user_id <> referrer_user_id),

    -- Ensures that the invitation code actually belongs to the referrer.
    CONSTRAINT user_referrals_code_owner_fk
        FOREIGN KEY (invitation_code_id, referrer_user_id)
        REFERENCES public.user_invitation_codes (id, user_id)
        ON DELETE RESTRICT
);

CREATE INDEX user_referrals_referrer_user_id_idx
    ON public.user_referrals (referrer_user_id);

ALTER TABLE public.user_referrals
    ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.user_referrals
    FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.user_referrals
    TO authenticated;

CREATE POLICY "Users can read referrals attributed to them"
    ON public.user_referrals
    FOR SELECT
    TO authenticated
    USING (referrer_user_id = (SELECT auth.uid()));


-- ============================================================================
-- 6. PROTECT REFERRAL ATTRIBUTION AGAINST MODIFICATION
-- ============================================================================

CREATE OR REPLACE FUNCTION public.prevent_help2play_referral_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN

    RAISE EXCEPTION
        'Help2Play referral attribution is permanent and cannot be modified';

END;
$function$;

REVOKE ALL ON FUNCTION public.prevent_help2play_referral_update()
    FROM PUBLIC, anon, authenticated;

CREATE TRIGGER prevent_help2play_referral_update_trigger
    BEFORE UPDATE ON public.user_referrals
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_help2play_referral_update();


-- ============================================================================
-- 7. NEW AUTH USER HANDLER
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_help2play_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_invitation_code text;
    v_referrer_user_id uuid;
    v_invitation_code_id uuid;
    v_code_number bigint;
BEGIN

    -- ------------------------------------------------------------------------
    -- A. Generate the new user's permanent invitation code.
    -- ------------------------------------------------------------------------

    v_code_number := pg_catalog.nextval(
        'public.help2play_invitation_code_seq'::regclass
    );

    INSERT INTO public.user_invitation_codes (
        user_id,
        code
    )
    VALUES (
        NEW.id,
        'A' || pg_catalog.lpad(
            v_code_number::text,
            GREATEST(
                5,
                pg_catalog.char_length(v_code_number::text)
            ),
            '0'
        )
    )
    ON CONFLICT (user_id) DO NOTHING;


    -- ------------------------------------------------------------------------
    -- B. Read the optional invitation code from signup metadata.
    -- ------------------------------------------------------------------------

    v_invitation_code := pg_catalog.upper(
        pg_catalog.btrim(
            NEW.raw_user_meta_data ->> 'help2play_invitation_code'
        )
    );

    IF v_invitation_code IS NULL
       OR v_invitation_code = '' THEN
        RETURN NEW;
    END IF;

    IF pg_catalog.char_length(v_invitation_code) > 32
       OR v_invitation_code !~ '^A[0-9]{5,}$' THEN
        RETURN NEW;
    END IF;


    -- ------------------------------------------------------------------------
    -- C. Resolve the invitation code against the authoritative database.
    -- ------------------------------------------------------------------------

    SELECT
        c.id,
        c.user_id
    INTO
        v_invitation_code_id,
        v_referrer_user_id
    FROM public.user_invitation_codes AS c
    WHERE c.code = v_invitation_code;


    -- Invalid codes and self-referrals are ignored.

    IF v_invitation_code_id IS NULL
       OR v_referrer_user_id IS NULL
       OR v_referrer_user_id = NEW.id THEN
        RETURN NEW;
    END IF;


    -- ------------------------------------------------------------------------
    -- D. Record permanent attribution.
    -- ------------------------------------------------------------------------

    INSERT INTO public.user_referrals (
        referred_user_id,
        referrer_user_id,
        invitation_code_id
    )
    VALUES (
        NEW.id,
        v_referrer_user_id,
        v_invitation_code_id
    )
    ON CONFLICT (referred_user_id) DO NOTHING;

    RETURN NEW;

END;
$function$;

REVOKE ALL ON FUNCTION public.handle_help2play_new_auth_user()
    FROM PUBLIC, anon, authenticated;


-- ============================================================================
-- 8. AUTH USER CREATION TRIGGER
-- ============================================================================

CREATE TRIGGER on_auth_user_created_help2play_invitation
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_help2play_new_auth_user();


-- ============================================================================
-- 9. COMPLETE
-- ============================================================================

COMMIT;