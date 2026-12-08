CREATE OR REPLACE FUNCTION public.cancel_own_cleat_request (
  p_reservation_id uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
DECLARE
  v_requester_id uuid;
  v_status text;
BEGIN
  SELECT r.requester_id, r.status
    INTO v_requester_id, v_status
  FROM public.cleat_reservations r
  WHERE r.id = p_reservation_id
  FOR UPDATE;

  IF NOT FOUND OR v_requester_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  IF v_status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending requests can be cancelled';
  END IF;

  UPDATE public.cleat_reservations
  SET status = 'cancelled'
  WHERE id = p_reservation_id
    AND requester_id = auth.uid()
    AND status = 'pending';
END;
$function$;

GRANT EXECUTE ON FUNCTION "public"."cancel_own_cleat_request"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."cancel_own_cleat_request"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."cancel_own_cleat_request"(uuid) TO "postgres";

REVOKE ALL ON FUNCTION "public"."cancel_own_cleat_request"(uuid) FROM PUBLIC, "anon", "service_role";
