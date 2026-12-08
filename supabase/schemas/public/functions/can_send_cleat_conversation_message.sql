CREATE OR REPLACE FUNCTION public.can_send_cleat_conversation_message (
  p_reservation_id uuid
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$

    SELECT EXISTS (
        SELECT 1
        FROM public.cleat_reservations AS r
        JOIN public.cleat_listings AS l
            ON l.id = r.listing_id
        WHERE r.id = p_reservation_id
          AND auth.uid() IS NOT NULL
          AND (
              r.requester_id = auth.uid()
              OR l.owner_id = auth.uid()
          )
          AND (
              (
                  r.status = 'pending'
                  AND l.status = 'available'
              )
              OR
              (
                  r.status = 'accepted'
                  AND l.status = 'reserved'
              )
          )
    );

$function$;

GRANT EXECUTE ON FUNCTION "public"."can_send_cleat_conversation_message"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."can_send_cleat_conversation_message"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."can_send_cleat_conversation_message"(uuid) TO "postgres";

REVOKE ALL ON FUNCTION "public"."can_send_cleat_conversation_message"(uuid) FROM PUBLIC, "anon", "service_role";
