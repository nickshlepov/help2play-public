CREATE OR REPLACE FUNCTION public.complete_cleat_reservation (
  p_reservation_id uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$

DECLARE
    v_listing_id uuid;
    v_owner_id uuid;
    v_listing_status text;
    v_reservation_status text;
    v_rows integer;

BEGIN

    SELECT r.listing_id
    INTO v_listing_id
    FROM public.cleat_reservations r
    WHERE r.id = p_reservation_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Reservation not found';
    END IF;

    SELECT l.owner_id, l.status
    INTO v_owner_id, v_listing_status
    FROM public.cleat_listings l
    WHERE l.id = v_listing_id
    FOR UPDATE;

    IF NOT FOUND OR v_owner_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    SELECT r.status
    INTO v_reservation_status
    FROM public.cleat_reservations r
    WHERE r.id = p_reservation_id
      AND r.listing_id = v_listing_id
    FOR UPDATE;

    IF NOT FOUND
       OR v_reservation_status <> 'accepted'
       OR v_listing_status <> 'reserved' THEN
        RAISE EXCEPTION 'Reservation is not active';
    END IF;

    UPDATE public.cleat_reservations
    SET status = 'completed'
    WHERE id = p_reservation_id
      AND status = 'accepted';

    GET DIAGNOSTICS v_rows = ROW_COUNT;

    IF v_rows = 0 THEN
        RAISE EXCEPTION 'Reservation is no longer active';
    END IF;

    UPDATE public.cleat_listings
    SET status = 'completed'
    WHERE id = v_listing_id;

END;

$function$;

REVOKE ALL ON FUNCTION "public"."complete_cleat_reservation"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."complete_cleat_reservation"(uuid) TO "postgres";

REVOKE ALL ON FUNCTION "public"."complete_cleat_reservation"(uuid) FROM PUBLIC, "anon", "authenticated", "service_role";
