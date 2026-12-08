-- Help2Play Migration 96
-- Make parent profile last name mandatory (1–30 trimmed characters).
--
-- Existing profiles were checked before this migration; no profiles have a
-- missing or blank last name. The canonical profile-save RPC provides a
-- user-friendly validation message, while the table constraints protect all
-- database write paths.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Enforce mandatory last name at the table level.
-- ---------------------------------------------------------------------------

ALTER TABLE public.parent_contacts
    ALTER COLUMN last_name SET NOT NULL;

ALTER TABLE public.parent_contacts
    DROP CONSTRAINT parent_contacts_name_lengths_check;

ALTER TABLE public.parent_contacts
    ADD CONSTRAINT parent_contacts_name_lengths_check
    CHECK (
        pg_catalog.char_length(pg_catalog.btrim(first_name)) BETWEEN 1 AND 20
        AND pg_catalog.char_length(pg_catalog.btrim(last_name)) BETWEEN 1 AND 30
    );

COMMENT ON COLUMN public.parent_contacts.last_name IS
    'Required parent last name; 1–30 characters after trimming whitespace.';


-- ---------------------------------------------------------------------------
-- 2. Update canonical profile-save validation.
--    Preserve the existing function signature and all unrelated behavior.
-- ---------------------------------------------------------------------------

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
    v_last_name text := pg_catalog.btrim(p_last_name);
    v_phone_digits text;
    v_phone text;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    -- First name: required, maximum 20 characters.
    IF v_first_name IS NULL
       OR pg_catalog.char_length(v_first_name) < 1
       OR pg_catalog.char_length(v_first_name) > 20 THEN
        RAISE EXCEPTION 'Please enter your first name (1–20 characters).';
    END IF;

    -- Last name: required, maximum 30 characters.
    -- This message is intended to be clear and actionable for the user.
    IF v_last_name IS NULL
       OR pg_catalog.char_length(v_last_name) < 1
       OR pg_catalog.char_length(v_last_name) > 30 THEN
        RAISE EXCEPTION 'Please enter your last name (1–30 characters).';
    END IF;

    -- Normalize phone number.
    v_phone_digits := pg_catalog.regexp_replace(
        pg_catalog.btrim(p_phone),
        '[^0-9]',
        '',
        'g'
    );

    IF v_phone_digits = '' THEN
        v_phone := NULL;
    ELSE
        -- Remove country code only when exactly 11 digits
        -- and the first digit is 1.
        IF pg_catalog.length(v_phone_digits) = 11
           AND pg_catalog.left(v_phone_digits, 1) = '1' THEN
            v_phone_digits := pg_catalog.substring(
                v_phone_digits, 2
            );
        END IF;

        IF pg_catalog.length(v_phone_digits) <> 10 THEN
            RAISE EXCEPTION
                'Phone number must contain 10 digits, optionally preceded by country code 1';
        END IF;

        v_phone := v_phone_digits;
    END IF;

    -- Preserve existing legal document version validation.
    IF p_privacy_policy_version IS DISTINCT FROM '1.0'
       OR p_terms_of_use_version IS DISTINCT FROM '1.0' THEN
        RAISE EXCEPTION
            'Current Privacy Policy and Terms of Use acceptance is required';
    END IF;

    -- Save the profile. The club is fixed here and independently enforced
    -- by the table trigger for all write paths.
    INSERT INTO public.parent_contacts (
        user_id,
        first_name,
        last_name,
        club,
        phone
    )
    VALUES (
        v_user_id,
        v_first_name,
        v_last_name,
        'Oak Ridges SC',
        v_phone
    )
    ON CONFLICT (user_id)
    DO UPDATE SET
        first_name = EXCLUDED.first_name,
        last_name = EXCLUDED.last_name,
        club = 'Oak Ridges SC',
        phone = EXCLUDED.phone;

    -- Preserve atomic legal acknowledgement recording.
    INSERT INTO public.help2play_legal_acknowledgements (
        user_id,
        document_type,
        document_version,
        action_type
    )
    VALUES
        (v_user_id, 'privacy_policy', '1.0', 'profile_save'),
        (v_user_id, 'terms_of_use', '1.0', 'profile_save')
    ON CONFLICT DO NOTHING;
END;
$function$;

-- Explicitly preserve the existing RPC permissions.
REVOKE ALL ON FUNCTION public.save_help2play_profile_with_consents(
    text, text, text, text, text, text
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.save_help2play_profile_with_consents(
    text, text, text, text, text, text
) TO authenticated;

COMMIT;
