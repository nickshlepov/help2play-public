CREATE OR REPLACE FUNCTION public.get_cleat_conversation_participant_profile (
  p_reservation_id uuid
)
  RETURNS TABLE (
    user_id    uuid,
    first_name text,
    last_name  text,
    team       text
  )
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select
    pc.user_id,
    pc.first_name,
    pc.last_name,
    pc.team
  from public.cleat_reservations r
  join public.cleat_listings l
    on l.id = r.listing_id
  join public.parent_contacts pc
    on pc.user_id = case
      when r.requester_id = auth.uid() then l.owner_id
      else r.requester_id
    end
  where r.id = p_reservation_id
    and auth.uid() is not null
    and (
      r.requester_id = auth.uid()
      or l.owner_id = auth.uid()
    );
$function$;

GRANT EXECUTE ON FUNCTION "public"."get_cleat_conversation_participant_profile"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."get_cleat_conversation_participant_profile"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_cleat_conversation_participant_profile"(uuid) TO "postgres";

REVOKE ALL ON FUNCTION "public"."get_cleat_conversation_participant_profile"(uuid) FROM PUBLIC, "anon", "service_role";
