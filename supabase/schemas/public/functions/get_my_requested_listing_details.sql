CREATE OR REPLACE FUNCTION public.get_my_requested_listing_details()
  RETURNS TABLE (
    listing_id uuid,
    brand      text,
    size       text
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
    SELECT DISTINCT
        l.id,
        l.brand,
        l.size
    FROM public.cleat_reservations r
    JOIN public.cleat_listings l
        ON l.id = r.listing_id
    WHERE r.requester_id = (SELECT auth.uid());
$function$;

GRANT EXECUTE ON FUNCTION "public"."get_my_requested_listing_details"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."get_my_requested_listing_details"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_my_requested_listing_details"() TO "postgres";

REVOKE ALL ON FUNCTION "public"."get_my_requested_listing_details"() FROM PUBLIC, "anon", "service_role";
