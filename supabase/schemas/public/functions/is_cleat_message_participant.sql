CREATE OR REPLACE FUNCTION public.is_cleat_message_participant (
  p_reservation_id uuid
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public'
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
    );
$function$;

GRANT EXECUTE ON FUNCTION "public"."is_cleat_message_participant"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."is_cleat_message_participant"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_cleat_message_participant"(uuid) TO "postgres";

REVOKE ALL ON FUNCTION "public"."is_cleat_message_participant"(uuid) FROM PUBLIC, "anon", "service_role";
