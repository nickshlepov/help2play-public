CREATE OR REPLACE FUNCTION public.queue_listing_photo_cleanup()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
BEGIN
    INSERT INTO public.listing_photo_cleanup_queue (
        bucket_id,
        object_path,
        listing_id
    )
    SELECT
        'cleat-photos',
        lp.storage_path,
        OLD.id
    FROM public.listing_photos AS lp
    WHERE lp.listing_id = OLD.id
    ON CONFLICT (bucket_id, object_path) DO NOTHING;

    RETURN OLD;
END;
$function$;

GRANT EXECUTE ON FUNCTION "public"."queue_listing_photo_cleanup"() TO PUBLIC;

REVOKE ALL ON FUNCTION "public"."queue_listing_photo_cleanup"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."queue_listing_photo_cleanup"() TO "postgres";

REVOKE ALL ON FUNCTION "public"."queue_listing_photo_cleanup"() FROM "anon", "authenticated", "service_role";
