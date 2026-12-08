CREATE OR REPLACE FUNCTION public.mark_cleat_conversation_read (
  p_reservation_id uuid,
  p_message_id     uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
DECLARE
    v_user_id uuid;
    v_message_created_at timestamptz;
    v_is_requester boolean;
    v_is_owner boolean;
BEGIN
    v_user_id := auth.uid();

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    SELECT
        cm.created_at,
        (r.requester_id = v_user_id),
        (l.owner_id = v_user_id)
    INTO
        v_message_created_at,
        v_is_requester,
        v_is_owner
    FROM public.cleat_messages AS cm
    JOIN public.cleat_reservations AS r
        ON r.id = cm.reservation_id
    JOIN public.cleat_listings AS l
        ON l.id = r.listing_id
    WHERE cm.id = p_message_id
      AND cm.reservation_id = p_reservation_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Message not found in this conversation';
    END IF;

    IF NOT v_is_requester AND NOT v_is_owner THEN
        RAISE EXCEPTION 'You are not a participant in this conversation';
    END IF;

    IF v_is_requester THEN
        UPDATE public.cleat_reservations
        SET requester_last_read_at = GREATEST(
            requester_last_read_at,
            v_message_created_at
        )
        WHERE id = p_reservation_id;
    ELSE
        UPDATE public.cleat_reservations
        SET owner_last_read_at = GREATEST(
            owner_last_read_at,
            v_message_created_at
        )
        WHERE id = p_reservation_id;
    END IF;
END;
$function$;

GRANT EXECUTE ON FUNCTION "public"."mark_cleat_conversation_read"(uuid, uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."mark_cleat_conversation_read"(uuid, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."mark_cleat_conversation_read"(uuid, uuid) TO "postgres";

REVOKE ALL ON FUNCTION "public"."mark_cleat_conversation_read"(uuid, uuid) FROM PUBLIC, "anon", "service_role";
