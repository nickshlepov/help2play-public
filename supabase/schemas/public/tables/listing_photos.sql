CREATE TABLE "public"."listing_photos" (
  "id"                  uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "listing_id"          uuid                     NOT NULL,
  "storage_path"        text                     NOT NULL,
  "created_at"          timestamp with time zone NOT NULL DEFAULT now(),
  "moderation_status"   text                     NOT NULL DEFAULT 'pending',
  "moderation_provider" text,
  "moderation_result"   jsonb,
  "moderated_at"        timestamp with time zone,
  "processed_mime_type" text,
  "processed_size_bytes" bigint,
  "image_width"         integer,
  "image_height"        integer,
  CONSTRAINT "listing_photos_listing_id_fkey" FOREIGN KEY (listing_id) REFERENCES public.cleat_listings(id) ON DELETE CASCADE,
  CONSTRAINT "listing_photos_pkey" PRIMARY KEY (id),
  CONSTRAINT "listing_photos_storage_path_key" UNIQUE (storage_path),
  CONSTRAINT "listing_photos_moderation_status_check" CHECK (moderation_status IN ('pending', 'approved', 'rejected')),
  CONSTRAINT "listing_photos_processed_size_check" CHECK (processed_size_bytes IS NULL OR processed_size_bytes > 0),
  CONSTRAINT "listing_photos_dimensions_check" CHECK ((image_width IS NULL OR image_width > 0) AND (image_height IS NULL OR image_height > 0))
);

CREATE INDEX "listing_photos_listing_moderation_idx"
  ON public.listing_photos (listing_id, moderation_status);

ALTER TABLE "public"."listing_photos"
  ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners can add photos to editable listings" ON "public"."listing_photos"
  FOR INSERT TO "authenticated"
  WITH CHECK (((EXISTS ( SELECT 1
   FROM public.cleat_listings l
  WHERE ((l.id = listing_photos.listing_id) AND (l.owner_id = ( SELECT auth.uid() AS uid)) AND (l.status = ANY (ARRAY['draft'::text, 'available'::text]))))) AND
    (storage_path ~~ ((((( SELECT auth.uid() AS uid))::text || '/'::text) || (listing_id)::text) || '/%'::text))));

CREATE POLICY "Owners can remove photos from editable listings" ON "public"."listing_photos"
  FOR DELETE TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.cleat_listings l
  WHERE ((l.id = listing_photos.listing_id) AND (l.owner_id = ( SELECT auth.uid() AS uid)) AND (l.status = ANY (ARRAY['draft'::text, 'available'::text]))))));

CREATE POLICY "Owners can view photos for their listings" ON "public"."listing_photos"
  FOR SELECT TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.cleat_listings l
  WHERE ((l.id = listing_photos.listing_id) AND (l.owner_id = ( SELECT auth.uid() AS uid))))));

CREATE POLICY "Public can view photos for available listings" ON "public"."listing_photos"
  FOR SELECT TO "anon", "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.cleat_listings l
  WHERE ((l.id = listing_photos.listing_id) AND (l.status = 'available'::text)))));

CREATE POLICY "Public approved photo moderation guard" ON "public"."listing_photos"
  AS RESTRICTIVE FOR SELECT TO "anon"
  USING (moderation_status = 'approved' AND EXISTS (
    SELECT 1 FROM public.cleat_listings l
    WHERE l.id = listing_photos.listing_id AND l.status = 'available'
  ));

CREATE POLICY "Authenticated approved photo moderation guard" ON "public"."listing_photos"
  AS RESTRICTIVE FOR SELECT TO "authenticated"
  USING ((moderation_status = 'approved' AND EXISTS (
    SELECT 1 FROM public.cleat_listings l
    WHERE l.id = listing_photos.listing_id AND l.status = 'available'
  )) OR EXISTS (
    SELECT 1 FROM public.cleat_listings l
    WHERE l.id = listing_photos.listing_id AND l.owner_id = auth.uid()
  ));

REVOKE ALL ON TABLE "public"."listing_photos" FROM "anon";
GRANT SELECT ON TABLE "public"."listing_photos" TO "anon";
REVOKE ALL ON TABLE "public"."listing_photos" FROM "authenticated";
GRANT DELETE, INSERT, SELECT ON TABLE "public"."listing_photos" TO "authenticated";
REVOKE ALL ON TABLE "public"."listing_photos" FROM "postgres";
GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."listing_photos" TO "postgres";
REVOKE ALL ON TABLE "public"."listing_photos" FROM "service_role";
GRANT INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE "public"."listing_photos" TO "service_role";
