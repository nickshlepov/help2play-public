CREATE OR REPLACE FUNCTION public.publish_cleat_listing (
  p_listing_id uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$

DECLARE
    v_owner_id uuid;
    v_status text;
    v_photo_count bigint;

BEGIN

    SELECT l.owner_id, l.status
    INTO v_owner_id, v_status
    FROM public.cleat_listings l
    WHERE l.id = p_listing_id
    FOR UPDATE;

    IF NOT FOUND
       OR v_owner_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.parent_contacts pc
        WHERE pc.user_id = v_owner_id
          AND pg_catalog.length(
              pg_catalog.btrim(pc.first_name)
          ) > 0
    ) THEN
        RAISE EXCEPTION
            'Complete your Help2Play profile before publishing a listing';
    END IF;

    IF v_status <> 'draft' THEN
        RAISE EXCEPTION 'Only draft listings can be published';
    END IF;

    SELECT count(*)
    INTO v_photo_count
    FROM public.listing_photos p
    JOIN storage.objects o
        ON o.bucket_id = 'cleat-photos'
       AND o.name = p.storage_path
    WHERE p.listing_id = p_listing_id;

    IF v_photo_count < 1 THEN
        RAISE EXCEPTION
            'At least one uploaded photo is required before publishing';
    END IF;

    UPDATE public.cleat_listings
    SET status = 'available'
    WHERE id = p_listing_id;

END;

$function$;

GRANT EXECUTE ON FUNCTION "public"."publish_cleat_listing"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."publish_cleat_listing"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."publish_cleat_listing"(uuid) TO "postgres";

REVOKE ALL ON FUNCTION "public"."publish_cleat_listing"(uuid) FROM PUBLIC, "anon", "service_role";
