-- Help2Play Migration 95
-- Replace the Pilot 1.0 profile team value with a server-controlled club.
--
-- Pilot 1.0 has one club: Oak Ridges SC.
-- The legacy p_team RPC parameters remain temporarily for deployed-client
-- compatibility, but are deliberately ignored. The legacy table column is
-- retained temporarily and forcibly cleared until the application deployment
-- is verified; its removal belongs in a separate follow-up migration.
--
-- Club identity is not exposed through the conversation participant RPC.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Add the Pilot 1.0 club field and populate every existing profile.
-- ---------------------------------------------------------------------------

ALTER TABLE public.parent_contacts
    ADD COLUMN club text;

UPDATE public.parent_contacts
SET club = 'Oak Ridges SC',
    team = NULL;

ALTER TABLE public.parent_contacts
    ALTER COLUMN club SET NOT NULL;

ALTER TABLE public.parent_contacts
    ADD CONSTRAINT parent_contacts_club_check
    CHECK (pg_catalog.char_length(pg_catalog.btrim(club)) <= 50);

COMMENT ON COLUMN public.parent_contacts.club IS
    'Server-controlled Pilot 1.0 club. Not exposed to other families.';


-- ---------------------------------------------------------------------------
-- 2. Enforce the single Pilot 1.0 club for every insert and update.
--    This also prevents authenticated direct table writes from choosing a
--    different club or persisting values in the legacy team column.
-- ---------------------------------------------------------------------------

CREATE FUNCTION public.enforce_help2play_pilot_club()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
    NEW.club := 'Oak Ridges SC';
    NEW.team := NULL;
    RETURN NEW;
END;
$function$;

CREATE TRIGGER parent_contacts_enforce_help2play_pilot_club
BEFORE INSERT OR UPDATE ON public.parent_contacts
FOR EACH ROW
EXECUTE FUNCTION public.enforce_help2play_pilot_club();


-- ---------------------------------------------------------------------------
-- 3. Update the canonical profile-save RPC.
--    Keep p_team in the signature for compatibility, but do not read it,
--    validate it, or persist it. Existing name, phone and legal-consent
--    validation/recording remains unchanged.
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
    v_last_name text := NULLIF(pg_catalog.btrim(p_last_name), '');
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

REVOKE ALL ON FUNCTION public.save_help2play_profile_with_consents(
    text, text, text, text, text, text
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.save_help2play_profile_with_consents(
    text, text, text, text, text, text
) TO authenticated;


-- ---------------------------------------------------------------------------
-- 4. Update the trusted server-side profile-save wrapper.
--    Keep p_team in the signature, but do not forward its value.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.trusted_save_help2play_profile_with_consents(
    p_actor_id uuid,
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
BEGIN
    IF p_actor_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM auth.users u WHERE u.id = p_actor_id
    ) THEN
        RAISE EXCEPTION 'Valid user identity required';
    END IF;

    -- Set the verified actor context for existing auth.uid()-based RPC logic.
    PERFORM pg_catalog.set_config(
        'request.jwt.claim.sub', p_actor_id::text, true
    );

    -- NULL occupies the legacy p_team argument; caller-supplied team data
    -- is intentionally not forwarded to the canonical save function.
    PERFORM public.save_help2play_profile_with_consents(
        p_first_name,
        p_last_name,
        NULL,
        p_phone,
        p_privacy_policy_version,
        p_terms_of_use_version
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.trusted_save_help2play_profile_with_consents(
    uuid, text, text, text, text, text, text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.trusted_save_help2play_profile_with_consents(
    uuid, text, text, text, text, text, text
) TO service_role;


-- ---------------------------------------------------------------------------
-- 5. Remove club/team from the conversation participant profile response.
--    PostgreSQL requires dropping the function to change its TABLE return
--    shape. Restore its existing authenticated-only execution permissions.
-- ---------------------------------------------------------------------------

DROP FUNCTION public.get_cleat_conversation_participant_profile(uuid);

CREATE FUNCTION public.get_cleat_conversation_participant_profile(
    p_reservation_id uuid
)
RETURNS TABLE (
    user_id uuid,
    first_name text,
    last_name text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $function$
    SELECT
        pc.user_id,
        pc.first_name,
        pc.last_name
    FROM public.cleat_reservations r
    JOIN public.cleat_listings l
        ON l.id = r.listing_id
    JOIN public.parent_contacts pc
        ON pc.user_id = CASE
            WHEN r.requester_id = auth.uid() THEN l.owner_id
            ELSE r.requester_id
        END
    WHERE r.id = p_reservation_id
      AND auth.uid() IS NOT NULL
      AND (
          r.requester_id = auth.uid()
          OR l.owner_id = auth.uid()
      );
$function$;

REVOKE ALL ON FUNCTION public.get_cleat_conversation_participant_profile(uuid)
    FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_cleat_conversation_participant_profile(uuid)
    TO authenticated;
REVOKE ALL ON FUNCTION public.get_cleat_conversation_participant_profile(uuid)
    FROM postgres;
GRANT EXECUTE ON FUNCTION public.get_cleat_conversation_participant_profile(uuid)
    TO postgres;


-- ---------------------------------------------------------------------------
-- 6. Keep historical text-safety records intact while accepting the new field.
-- ---------------------------------------------------------------------------

ALTER TABLE public.help2play_text_safety_rejections
    DROP CONSTRAINT help2play_text_safety_rejections_field_check;

ALTER TABLE public.help2play_text_safety_rejections
    ADD CONSTRAINT help2play_text_safety_rejections_field_check
    CHECK (affected_field IN (
        'first_name',
        'last_name',
        'team',
        'club',
        'listing_brand',
        'listing_description',
        'request_message'
    ));

COMMIT;
