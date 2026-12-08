CREATE TABLE "public"."cleat_reservations" (
  "id"                                        uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "listing_id"                                uuid                     NOT NULL,
  "requester_id"                              uuid                     NOT NULL,
  "status"                                    text                     NOT NULL DEFAULT 'pending'::text,
  "created_at"                                timestamp with time zone NOT NULL DEFAULT now(),
  "expires_at"                                timestamp with time zone,
  "requester_email"                           text,
  "message"                                   text,
  "reservation_started_at"                    timestamp with time zone,
  "extension_count"                           integer                  NOT NULL DEFAULT 0,
  "owner_confirmed_at"                        timestamp with time zone,
  "requester_confirmed_at"                    timestamp with time zone,
  "requester_last_read_at"                    timestamp with time zone,
  "owner_last_read_at"                        timestamp with time zone,
  "owner_notification_sent_at"                timestamp with time zone,
  "requester_acceptance_notification_sent_at" timestamp with time zone,
  CONSTRAINT "cleat_reservations_email_valid_length"
    CHECK (((requester_email IS NULL) OR ((char_length(TRIM(BOTH FROM requester_email)) >= 3) AND (char_length(TRIM(BOTH FROM requester_email)) <= 254)))),
  CONSTRAINT "cleat_reservations_extension_count_check" CHECK ((extension_count = ANY (ARRAY[0, 1]))),
  CONSTRAINT "cleat_reservations_listing_id_fkey" FOREIGN KEY (listing_id) REFERENCES public.cleat_listings(id) ON DELETE CASCADE,
  CONSTRAINT "cleat_reservations_message_check" CHECK (((message IS NULL) OR (char_length(message) <= 500))),
  CONSTRAINT "cleat_reservations_pkey" PRIMARY KEY (id),
  CONSTRAINT "cleat_reservations_requester_id_fkey" FOREIGN KEY (requester_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  CONSTRAINT "cleat_reservations_status_check"
    CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'declined'::text, 'cancelled'::text, 'completed'::text, 'expired'::text])))
);

ALTER TABLE "public"."cleat_reservations"
  ENABLE ROW LEVEL SECURITY;

CREATE INDEX cleat_reservations_listing_email_created_idx ON public.cleat_reservations USING btree (listing_id, lower(TRIM(BOTH FROM requester_email)), created_at DESC)
  WHERE (requester_email IS NOT NULL);

CREATE INDEX cleat_reservations_listing_id_idx ON public.cleat_reservations USING btree (listing_id);

CREATE UNIQUE INDEX cleat_reservations_one_active_email_idx ON public.cleat_reservations USING btree (listing_id, lower(TRIM(BOTH FROM requester_email)))
  WHERE ((requester_email IS NOT NULL) AND (status = ANY (ARRAY['pending'::text, 'accepted'::text])));

CREATE INDEX cleat_reservations_rate_limit_idx ON public.cleat_reservations USING btree (listing_id, lower(btrim(requester_email)), created_at DESC)
  WHERE (requester_email IS NOT NULL);

CREATE INDEX cleat_reservations_requester_id_idx ON public.cleat_reservations USING btree (requester_id);

CREATE POLICY "Listing owners can view reservations" ON "public"."cleat_reservations"
  FOR SELECT
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.cleat_listings l
  WHERE ((l.id = cleat_reservations.listing_id) AND (l.owner_id = ( SELECT auth.uid() AS uid))))));

CREATE POLICY "Requesters can view their own reservations" ON "public"."cleat_reservations"
  FOR SELECT
  TO "authenticated"
  USING ((requester_id = ( SELECT auth.uid() AS uid)));

REVOKE ALL ON TABLE "public"."cleat_reservations" FROM "authenticated";

GRANT SELECT ON TABLE "public"."cleat_reservations" TO "authenticated";

REVOKE ALL ON TABLE "public"."cleat_reservations" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."cleat_reservations" TO "postgres";

REVOKE ALL ON TABLE "public"."cleat_reservations" FROM "service_role";

GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."cleat_reservations" TO "service_role";

REVOKE ALL ON TABLE "public"."cleat_reservations" FROM "anon";
