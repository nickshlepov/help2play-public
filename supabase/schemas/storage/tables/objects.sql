CREATE POLICY "Owners can delete photos from editable cleat listings" ON "storage"."objects"
  FOR DELETE
  TO "authenticated"
  USING (((bucket_id = 'cleat-photos'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) AND (EXISTS ( SELECT 1
   FROM public.cleat_listings l
  WHERE (((l.id)::text = (storage.foldername(objects.name))[2]) AND (l.owner_id = ( SELECT auth.uid() AS uid)) AND (l.status = ANY (ARRAY['draft'::text, 'available'::text])))))));

CREATE POLICY "Owners can upload photos to editable cleat listings" ON "storage"."objects"
  FOR INSERT
  TO "authenticated"
  WITH CHECK (((bucket_id = 'cleat-photos'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) AND (EXISTS ( SELECT 1
   FROM public.cleat_listings l
  WHERE (((l.id)::text = (storage.foldername(objects.name))[2]) AND (l.owner_id = ( SELECT auth.uid() AS uid)) AND (l.status = ANY (ARRAY['draft'::text, 'available'::text])))))));

CREATE POLICY "Owners can view their cleat photos" ON "storage"."objects"
  FOR SELECT
  TO "authenticated"
  USING (((bucket_id = 'cleat-photos'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

CREATE POLICY "Public can view photos for available cleats" ON "storage"."objects"
  FOR SELECT
  TO "anon", "authenticated"
  USING (((bucket_id = 'cleat-photos'::text) AND (EXISTS ( SELECT 1
   FROM (public.listing_photos p
     JOIN public.cleat_listings l ON ((l.id = p.listing_id)))
  WHERE ((p.storage_path = objects.name) AND (l.status = 'available'::text))))));
