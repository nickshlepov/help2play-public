CREATE TABLE "public"."cleat_listings" (
  "id"               uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "size"             text                     NOT NULL,
  "condition"        text                     NOT NULL,
  "brand"            text,
  "notes"            text,
  "status"           text                     NOT NULL DEFAULT 'available'::text,
  "created_at"       timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"       timestamp with time zone NOT NULL DEFAULT now(),
  "owner_id"         uuid                     NOT NULL,
  "handover_methods" text[]                   NOT NULL DEFAULT ARRAY['weekday_practice'::text],
  CONSTRAINT "cleat_listings_condition_check" CHECK ((condition = ANY (ARRAY['New'::text, 'Like new'::text, 'Used — good condition'::text]))),
  CONSTRAINT "cleat_listings_handover_methods_check"
    CHECK (((cardinality(handover_methods) >= 1) AND (handover_methods <@ ARRAY['weekday_practice'::text, 'weekend_practice'::text, 'club_office'::text]))),
  CONSTRAINT "cleat_listings_notes_check" CHECK ((char_length(notes) <= 250)),
  CONSTRAINT "cleat_listings_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  CONSTRAINT "cleat_listings_pkey" PRIMARY KEY (id),
  CONSTRAINT "cleat_listings_status_check" CHECK ((status = ANY (ARRAY['draft'::text, 'available'::text, 'reserved'::text, 'completed'::text, 'withdrawn'::text])))
);

ALTER TABLE "public"."cleat_listings"
  ENABLE ROW LEVEL SECURITY;

CREATE INDEX cleat_listings_owner_id_idx ON public.cleat_listings USING btree (owner_id);

CREATE TRIGGER cleat_listings_queue_photo_cleanup
  BEFORE DELETE ON public.cleat_listings
  FOR EACH ROW
  EXECUTE FUNCTION public.queue_listing_photo_cleanup();

CREATE TRIGGER cleat_listings_set_updated_at
  BEFORE UPDATE ON public.cleat_listings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE POLICY "Anyone can browse available listings" ON "public"."cleat_listings"
  FOR SELECT
  TO "anon", "authenticated"
  USING ((status = 'available'::text));

CREATE POLICY "Owners can create draft listings" ON "public"."cleat_listings"
  FOR INSERT
  TO "authenticated"
  WITH CHECK (((owner_id = ( SELECT auth.uid() AS uid)) AND (status = 'draft'::text)));

CREATE POLICY "Owners can delete their own draft listings" ON "public"."cleat_listings"
  FOR DELETE
  TO "authenticated"
  USING (((owner_id = ( SELECT auth.uid() AS uid)) AND (status = 'draft'::text)));

CREATE POLICY "Owners can update their listings" ON "public"."cleat_listings"
  FOR UPDATE
  TO "authenticated"
  USING ((owner_id = ( SELECT auth.uid() AS uid)))
  WITH CHECK ((owner_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "Owners can view their listings" ON "public"."cleat_listings"
  FOR SELECT
  TO "authenticated"
  USING ((owner_id = ( SELECT auth.uid() AS uid)));

REVOKE ALL ON TABLE "public"."cleat_listings" FROM "anon";

GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE "public"."cleat_listings" TO "anon";

REVOKE ALL ON TABLE "public"."cleat_listings" FROM "authenticated";

REVOKE ALL ("brand") ON TABLE "public"."cleat_listings" FROM "authenticated";

GRANT UPDATE ("brand") ON TABLE "public"."cleat_listings" TO "authenticated";

REVOKE ALL ("condition") ON TABLE "public"."cleat_listings" FROM "authenticated";

GRANT UPDATE ("condition") ON TABLE "public"."cleat_listings" TO "authenticated";

REVOKE ALL ("handover_methods") ON TABLE "public"."cleat_listings" FROM "authenticated";

GRANT UPDATE ("handover_methods") ON TABLE "public"."cleat_listings" TO "authenticated";

REVOKE ALL ("notes") ON TABLE "public"."cleat_listings" FROM "authenticated";

GRANT UPDATE ("notes") ON TABLE "public"."cleat_listings" TO "authenticated";

REVOKE ALL ("size") ON TABLE "public"."cleat_listings" FROM "authenticated";

GRANT UPDATE ("size") ON TABLE "public"."cleat_listings" TO "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE "public"."cleat_listings" TO "authenticated";

REVOKE ALL ON TABLE "public"."cleat_listings" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."cleat_listings" TO "postgres";

REVOKE ALL ON TABLE "public"."cleat_listings" FROM "service_role";

GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE "public"."cleat_listings" TO "service_role";
