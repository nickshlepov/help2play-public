-- Help2Play Migration 86
-- Profile validation and North American phone normalization.
--
-- First name: 1–20 characters
-- Last name:  0–30 characters
-- Team:       0–20 characters
-- Phone:      NULL or exactly 10 digits
--
-- Existing legal acknowledgement behaviour is preserved.

BEGIN;

-- 1. Preflight: reject existing profile data that cannot
--    safely comply with the new limits.

DO $migration$
DECLARE
    v_invalid_names bigint;
    v_invalid_phones bigint;
BEGIN
    SELECT count(*)
    INTO v_invalid_names
    FROM public.parent_contacts
    WHERE pg_catalog.char_length(pg_catalog.btrim(first_name)) NOT BETWEEN 1 AND 20
       OR (
            last_name IS NOT NULL
            AND pg_catalog.char_length(pg_catalog.btrim(last_name)) > 30
       )
       OR (
            team IS NOT NULL
            AND pg_catalog.char_length(pg_catalog.btrim(team)) > 20
       );

    IF v_invalid_names > 0 THEN
        RAISE EXCEPTION
            'Migration 86 stopped: % existing profiles exceed the new name/team limits. Review these records before retrying.',
            v_invalid_names;
    END IF;

    SELECT count(*)
    INTO v_invalid_phones
    FROM public.parent_contacts
    WHERE phone IS NOT NULL
      AND pg_catalog.btrim(phone) <> ''
      AND NOT (
          pg_catalog.length(
              pg_catalog.regexp_replace(
                  pg_catalog.btrim(phone),
                  '[^0-9]',
                  '',
                  'g'
              )
          ) = 10
          OR (
              pg_catalog.length(
                  pg_catalog.regexp_replace(
                      pg_catalog.btrim(phone),
                      '[^0-9]',
                      '',
                      'g'
                  )
              ) = 11
              AND pg_catalog.left(
                  pg_catalog.regexp_replace(
                      pg_catalog.btrim(phone),
                      '[^0-9]',
                      '',
                      'g'
                  ),
                  1
              ) = '1'
          )
      );

    IF v_invalid_phones > 0 THEN
        RAISE EXCEPTION
            'Migration 86 stopped: % existing phone numbers cannot be normalized to 10 digits. Review these records before retrying.',
            v_invalid_phones;
    END IF;
END;
$migration$;


-- 2. Normalize existing phone numbers.
--    Strip formatting characters.
--    Remove leading country code 1 only when there are 11 digits.

UPDATE public.parent_contacts
SET phone = CASE
    WHEN phone IS NULL OR pg_catalog.btrim(phone) = ''
        THEN NULL
    ELSE
        CASE
            WHEN pg_catalog.length(
                pg_catalog.regexp_replace(phone, '[^0-9]', '', 'g')
            ) = 11
            THEN pg_catalog.substring(
                pg_catalog.regexp_replace(phone, '[^0-9]', '', 'g'),
                2
            )
            ELSE pg_catalog.regexp_replace(phone, '[^0-9]', '', 'g')
        END
END
WHERE phone IS NOT NULL;


-- 3. Replace profile constraints.

ALTER TABLE public.parent_contacts
    DROP CONSTRAINT IF EXISTS parent_contacts_phone_check;

ALTER TABLE public.parent_contacts
    DROP CONSTRAINT IF EXISTS parent_contacts_team_check;

ALTER TABLE public.parent_contacts
    DROP CONSTRAINT IF EXISTS parent_contacts_name_lengths_check;

ALTER TABLE public.parent_contacts
    ADD CONSTRAINT parent_contacts_name_lengths_check
    CHECK (
        pg_catalog.char_length(pg_catalog.btrim(first_name))
            BETWEEN 1 AND 20
        AND (
            last_name IS NULL
            OR pg_catalog.char_length(pg_catalog.btrim(last_name)) <= 30
        )
    );

ALTER TABLE public.parent_contacts
    ADD CONSTRAINT parent_contacts_team_check
    CHECK (
        team IS NULL
        OR pg_catalog.char_length(pg_catalog.btrim(team)) <= 20
    );

ALTER TABLE public.parent_contacts
    ADD CONSTRAINT parent_contacts_phone_check
    CHECK (
        phone IS NULL
        OR phone ~ '^[0-9]{10}$'
    );


-- 4. Replace profile save RPC.
--    Preserve atomic profile save and legal acknowledgement recording.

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
    v_last_name text := NULLIF(pg_catalog.btrim(p_last_name), '');
    v_team text := NULLIF(pg_catalog.btrim(p_team), '');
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
        RAISE EXCEPTION 'First name must contain 1–20 characters';
    END IF;

    -- Last name: optional, maximum 30 characters.
    IF v_last_name IS NOT NULL
       AND pg_catalog.char_length(v_last_name) > 30 THEN
        RAISE EXCEPTION 'Last name must contain 30 characters or fewer';
    END IF;

    -- Team: optional, maximum 20 characters.
    IF v_team IS NOT NULL
       AND pg_catalog.char_length(v_team) > 20 THEN
        RAISE EXCEPTION 'Team must contain 20 characters or fewer';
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

    -- Save profile.
    INSERT INTO public.parent_contacts (
        user_id,
        first_name,
        last_name,
        team,
        phone
    )
    VALUES (
        v_user_id,
        v_first_name,
        v_last_name,
        v_team,
        v_phone
    )
    ON CONFLICT (user_id)
    DO UPDATE SET
        first_name = EXCLUDED.first_name,
        last_name = EXCLUDED.last_name,
        team = EXCLUDED.team,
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


-- 5. Preserve existing RPC permissions.

REVOKE ALL ON FUNCTION public.save_help2play_profile_with_consents(
    text, text, text, text, text, text
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.save_help2play_profile_with_consents(
    text, text, text, text, text, text
) TO authenticated;

COMMIT;