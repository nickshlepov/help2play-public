-- Help2Play: immediately enforce active Supabase Auth bans for existing JWTs.
-- Additive migration. Completed exchange history remains readable; all participation
-- and non-completed account activity is blocked while a restriction is active.

BEGIN;

CREATE OR REPLACE FUNCTION public.is_help2play_account_restricted()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
  SELECT COALESCE(
    (SELECT u.banned_until > statement_timestamp()
       FROM auth.users AS u
      WHERE u.id = (SELECT auth.uid())),
    false
  );
$function$;

CREATE OR REPLACE FUNCTION public.is_help2play_completed_listing_participant(p_listing_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
  SELECT EXISTS (
    SELECT 1
      FROM public.cleat_reservations AS r
      JOIN public.cleat_listings AS l ON l.id = r.listing_id
     WHERE r.listing_id = p_listing_id
       AND r.status = 'completed'
       AND (r.requester_id = (SELECT auth.uid()) OR l.owner_id = (SELECT auth.uid()))
  );
$function$;

CREATE OR REPLACE FUNCTION public.is_help2play_completed_reservation_participant(p_reservation_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
  SELECT EXISTS (
    SELECT 1
      FROM public.cleat_reservations AS r
      JOIN public.cleat_listings AS l ON l.id = r.listing_id
     WHERE r.id = p_reservation_id
       AND r.status = 'completed'
       AND (r.requester_id = (SELECT auth.uid()) OR l.owner_id = (SELECT auth.uid()))
  );
$function$;

REVOKE ALL ON FUNCTION public.is_help2play_account_restricted() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_help2play_completed_listing_participant(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_help2play_completed_reservation_participant(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_help2play_account_restricted() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_help2play_completed_listing_participant(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_help2play_completed_reservation_participant(uuid) TO authenticated, service_role;

COMMENT ON FUNCTION public.is_help2play_account_restricted() IS
  'True only when the calling user has an active Supabase Auth ban; used by restrictive RLS policies to stop already-issued JWTs.';

-- Listings: restricted users cannot participate or view active account listings.
-- Completed exchange listing records remain visible to their two participants.
DROP POLICY IF EXISTS help2play_active_restriction_guard_listings_select ON public.cleat_listings;
CREATE POLICY help2play_active_restriction_guard_listings_select
  ON public.cleat_listings AS RESTRICTIVE FOR SELECT TO authenticated
  USING (NOT public.is_help2play_account_restricted()
         OR public.is_help2play_completed_listing_participant(id));
DROP POLICY IF EXISTS help2play_active_restriction_guard_listings_insert ON public.cleat_listings;
CREATE POLICY help2play_active_restriction_guard_listings_insert
  ON public.cleat_listings AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (NOT public.is_help2play_account_restricted());
DROP POLICY IF EXISTS help2play_active_restriction_guard_listings_update ON public.cleat_listings;
CREATE POLICY help2play_active_restriction_guard_listings_update
  ON public.cleat_listings AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (NOT public.is_help2play_account_restricted())
  WITH CHECK (NOT public.is_help2play_account_restricted());
DROP POLICY IF EXISTS help2play_active_restriction_guard_listings_delete ON public.cleat_listings;
CREATE POLICY help2play_active_restriction_guard_listings_delete
  ON public.cleat_listings AS RESTRICTIVE FOR DELETE TO authenticated
  USING (NOT public.is_help2play_account_restricted());

-- Reservations: completed records remain readable; every write is blocked.
DROP POLICY IF EXISTS help2play_active_restriction_guard_reservations_select ON public.cleat_reservations;
CREATE POLICY help2play_active_restriction_guard_reservations_select
  ON public.cleat_reservations AS RESTRICTIVE FOR SELECT TO authenticated
  USING (NOT public.is_help2play_account_restricted()
         OR (status = 'completed' AND public.is_help2play_completed_reservation_participant(id)));
DROP POLICY IF EXISTS help2play_active_restriction_guard_reservations_insert ON public.cleat_reservations;
CREATE POLICY help2play_active_restriction_guard_reservations_insert
  ON public.cleat_reservations AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (NOT public.is_help2play_account_restricted());
DROP POLICY IF EXISTS help2play_active_restriction_guard_reservations_update ON public.cleat_reservations;
CREATE POLICY help2play_active_restriction_guard_reservations_update
  ON public.cleat_reservations AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (NOT public.is_help2play_account_restricted())
  WITH CHECK (NOT public.is_help2play_account_restricted());
DROP POLICY IF EXISTS help2play_active_restriction_guard_reservations_delete ON public.cleat_reservations;
CREATE POLICY help2play_active_restriction_guard_reservations_delete
  ON public.cleat_reservations AS RESTRICTIVE FOR DELETE TO authenticated
  USING (NOT public.is_help2play_account_restricted());

-- Messages: completed exchange conversations remain readable; sending is blocked.
DROP POLICY IF EXISTS help2play_active_restriction_guard_messages_select ON public.cleat_messages;
CREATE POLICY help2play_active_restriction_guard_messages_select
  ON public.cleat_messages AS RESTRICTIVE FOR SELECT TO authenticated
  USING (NOT public.is_help2play_account_restricted()
         OR public.is_help2play_completed_reservation_participant(reservation_id));
DROP POLICY IF EXISTS help2play_active_restriction_guard_messages_insert ON public.cleat_messages;
CREATE POLICY help2play_active_restriction_guard_messages_insert
  ON public.cleat_messages AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (NOT public.is_help2play_account_restricted());
DROP POLICY IF EXISTS help2play_active_restriction_guard_messages_update ON public.cleat_messages;
CREATE POLICY help2play_active_restriction_guard_messages_update
  ON public.cleat_messages AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (NOT public.is_help2play_account_restricted())
  WITH CHECK (NOT public.is_help2play_account_restricted());
DROP POLICY IF EXISTS help2play_active_restriction_guard_messages_delete ON public.cleat_messages;
CREATE POLICY help2play_active_restriction_guard_messages_delete
  ON public.cleat_messages AS RESTRICTIVE FOR DELETE TO authenticated
  USING (NOT public.is_help2play_account_restricted());

-- Listing-photo metadata: completed exchange photos can still be read by participants.
DROP POLICY IF EXISTS help2play_active_restriction_guard_photos_select ON public.listing_photos;
CREATE POLICY help2play_active_restriction_guard_photos_select
  ON public.listing_photos AS RESTRICTIVE FOR SELECT TO authenticated
  USING (NOT public.is_help2play_account_restricted()
         OR public.is_help2play_completed_listing_participant(listing_id));
DROP POLICY IF EXISTS help2play_active_restriction_guard_photos_insert ON public.listing_photos;
CREATE POLICY help2play_active_restriction_guard_photos_insert
  ON public.listing_photos AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (NOT public.is_help2play_account_restricted());
DROP POLICY IF EXISTS help2play_active_restriction_guard_photos_update ON public.listing_photos;
CREATE POLICY help2play_active_restriction_guard_photos_update
  ON public.listing_photos AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (NOT public.is_help2play_account_restricted())
  WITH CHECK (NOT public.is_help2play_account_restricted());
DROP POLICY IF EXISTS help2play_active_restriction_guard_photos_delete ON public.listing_photos;
CREATE POLICY help2play_active_restriction_guard_photos_delete
  ON public.listing_photos AS RESTRICTIVE FOR DELETE TO authenticated
  USING (NOT public.is_help2play_account_restricted());

-- Account profile is not part of completed exchange history.
DROP POLICY IF EXISTS help2play_active_restriction_guard_parent_contacts ON public.parent_contacts;
CREATE POLICY help2play_active_restriction_guard_parent_contacts
  ON public.parent_contacts AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT public.is_help2play_account_restricted())
  WITH CHECK (NOT public.is_help2play_account_restricted());

-- Storage: preserve reads of photos attached to completed exchanges; block all writes.
DROP POLICY IF EXISTS help2play_active_restriction_guard_cleat_storage_select ON storage.objects;
CREATE POLICY help2play_active_restriction_guard_cleat_storage_select
  ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    bucket_id <> 'cleat-photos'
    OR NOT public.is_help2play_account_restricted()
    OR EXISTS (
      SELECT 1 FROM public.listing_photos AS p
       WHERE p.storage_path = storage.objects.name
         AND public.is_help2play_completed_listing_participant(p.listing_id)
    )
  );
DROP POLICY IF EXISTS help2play_active_restriction_guard_cleat_storage_insert ON storage.objects;
CREATE POLICY help2play_active_restriction_guard_cleat_storage_insert
  ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (bucket_id <> 'cleat-photos' OR NOT public.is_help2play_account_restricted());
DROP POLICY IF EXISTS help2play_active_restriction_guard_cleat_storage_update ON storage.objects;
CREATE POLICY help2play_active_restriction_guard_cleat_storage_update
  ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (bucket_id <> 'cleat-photos' OR NOT public.is_help2play_account_restricted())
  WITH CHECK (bucket_id <> 'cleat-photos' OR NOT public.is_help2play_account_restricted());
DROP POLICY IF EXISTS help2play_active_restriction_guard_cleat_storage_delete ON storage.objects;
CREATE POLICY help2play_active_restriction_guard_cleat_storage_delete
  ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
  USING (bucket_id <> 'cleat-photos' OR NOT public.is_help2play_account_restricted());

COMMIT;
