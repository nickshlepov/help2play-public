CREATE OR REPLACE FUNCTION public.complete_due_cleat_reservations()
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$

DECLARE
    v_reservation record;
    v_completed_count integer := 0;
    v_now timestamptz := pg_catalog.now();

BEGIN

    FOR v_reservation IN

        SELECT
            r.id,
            r.listing_id
        FROM public.cleat_reservations r
        WHERE r.status = 'accepted'
          AND (
              r.owner_confirmed_at IS NOT NULL
              OR r.requester_confirmed_at IS NOT NULL
          )
          AND LEAST(
              COALESCE(r.owner_confirmed_at, 'infinity'::timestamptz),
              COALESCE(r.requester_confirmed_at, 'infinity'::timestamptz)
          ) <= v_now - interval '72 hours'
        ORDER BY r.created_at

    LOOP

        -- Lock listing first.
        PERFORM 1
        FROM public.cleat_listings l
        WHERE l.id = v_reservation.listing_id
          AND l.status = 'reserved'
        FOR UPDATE;

        IF NOT FOUND THEN
            CONTINUE;
        END IF;

        -- Recheck and lock reservation.
        PERFORM 1
        FROM public.cleat_reservations r
        WHERE r.id = v_reservation.id
          AND r.status = 'accepted'
          AND (
              r.owner_confirmed_at IS NOT NULL
              OR r.requester_confirmed_at IS NOT NULL
          )
          AND LEAST(
              COALESCE(r.owner_confirmed_at, 'infinity'::timestamptz),
              COALESCE(r.requester_confirmed_at, 'infinity'::timestamptz)
          ) <= pg_catalog.now() - interval '72 hours'
        FOR UPDATE;

        IF NOT FOUND THEN
            CONTINUE;
        END IF;

        UPDATE public.cleat_reservations
        SET status = 'completed'
        WHERE id = v_reservation.id
          AND status = 'accepted';

        IF FOUND THEN

            UPDATE public.cleat_listings
            SET status = 'completed',
                updated_at = pg_catalog.now()
            WHERE id = v_reservation.listing_id
              AND status = 'reserved';

            INSERT INTO public.cleat_messages (
                reservation_id,
                sender_id,
                message_type,
                message
            )
            VALUES (
                v_reservation.id,
                NULL,
                'handover',
                'One participant confirmed the handover. The 72-hour confirmation period has ended, and this exchange is now completed.'
            );

            v_completed_count := v_completed_count + 1;

        END IF;

    END LOOP;

    RETURN v_completed_count;

END;

$function$;

GRANT EXECUTE ON FUNCTION "public"."complete_due_cleat_reservations"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."complete_due_cleat_reservations"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."complete_due_cleat_reservations"() TO "postgres";

REVOKE ALL ON FUNCTION "public"."complete_due_cleat_reservations"() FROM PUBLIC, "anon", "authenticated";
