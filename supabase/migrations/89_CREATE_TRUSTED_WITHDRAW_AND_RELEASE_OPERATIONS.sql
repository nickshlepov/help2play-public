-- Help2Play Text Safety v1.2
-- Migration 89: trusted wrappers for user-authored withdrawal/cancellation text.
-- Apply only after the matching API route is deployed and verified.

BEGIN;

CREATE OR REPLACE FUNCTION public.trusted_withdraw_cleat_listing(
    p_actor_id uuid,
    p_listing_id uuid,
    p_message text DEFAULT NULL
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
    PERFORM pg_catalog.set_config('request.jwt.claim.sub', p_actor_id::text, true);
    PERFORM public.withdraw_cleat_listing(p_listing_id, p_message);
END;
$function$;

CREATE OR REPLACE FUNCTION public.trusted_release_cleat_reservation(
    p_actor_id uuid,
    p_reservation_id uuid,
    p_message text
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
    PERFORM pg_catalog.set_config('request.jwt.claim.sub', p_actor_id::text, true);
    PERFORM public.release_cleat_reservation(p_reservation_id, p_message);
END;
$function$;

REVOKE ALL ON FUNCTION public.trusted_withdraw_cleat_listing(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trusted_withdraw_cleat_listing(uuid, uuid, text) TO service_role;
REVOKE ALL ON FUNCTION public.trusted_release_cleat_reservation(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trusted_release_cleat_reservation(uuid, uuid, text) TO service_role;

COMMIT;
