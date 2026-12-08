CREATE TABLE "public"."listing_photo_cleanup_queue" (
  "id"              bigint                   GENERATED ALWAYS AS IDENTITY NOT NULL,
  "bucket_id"       text                     NOT NULL DEFAULT 'cleat-photos'::text,
  "object_path"     text                     NOT NULL,
  "listing_id"      uuid                     NOT NULL,
  "created_at"      timestamp with time zone NOT NULL DEFAULT now(),
  "attempt_count"   integer                  NOT NULL DEFAULT 0,
  "last_error"      text,
  "processed_at"    timestamp with time zone,
  "next_attempt_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "listing_photo_cleanup_queue_object_unique" UNIQUE (bucket_id, object_path),
  CONSTRAINT "listing_photo_cleanup_queue_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."listing_photo_cleanup_queue"
  ENABLE ROW LEVEL SECURITY;

CREATE INDEX listing_photo_cleanup_queue_pending_idx ON public.listing_photo_cleanup_queue USING btree (next_attempt_at, id)
  WHERE (processed_at IS NULL);

REVOKE ALL ON TABLE "public"."listing_photo_cleanup_queue" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."listing_photo_cleanup_queue" TO "postgres";

REVOKE ALL ON TABLE "public"."listing_photo_cleanup_queue" FROM "service_role";

GRANT DELETE, MAINTAIN, SELECT, UPDATE ON TABLE "public"."listing_photo_cleanup_queue" TO "service_role";

REVOKE ALL ON TABLE "public"."listing_photo_cleanup_queue" FROM "anon", "authenticated";

REVOKE ALL ON SEQUENCE "public"."listing_photo_cleanup_queue_id_seq" FROM "anon";

REVOKE ALL ON SEQUENCE "public"."listing_photo_cleanup_queue_id_seq" FROM "authenticated";

REVOKE ALL ON SEQUENCE "public"."listing_photo_cleanup_queue_id_seq" FROM "service_role";
