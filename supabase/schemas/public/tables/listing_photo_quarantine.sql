CREATE TABLE "public"."listing_photo_quarantine" (
  "id"              bigint                   GENERATED ALWAYS AS IDENTITY NOT NULL,
  "bucket_id"       text                     NOT NULL DEFAULT 'cleat-photos'::text,
  "original_path"   text                     NOT NULL,
  "quarantine_path" text                     NOT NULL,
  "status"          text                     NOT NULL DEFAULT 'detected'::text,
  "detected_at"     timestamp with time zone NOT NULL DEFAULT now(),
  "quarantined_at"  timestamp with time zone,
  "delete_after"    timestamp with time zone,
  "attempt_count"   integer                  NOT NULL DEFAULT 0,
  "next_attempt_at" timestamp with time zone NOT NULL DEFAULT now(),
  "last_error"      text,
  "created_at"      timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"      timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "listing_photo_quarantine_attempt_count_check" CHECK ((attempt_count >= 0)),
  CONSTRAINT "listing_photo_quarantine_bucket_id_check" CHECK ((bucket_id = 'cleat-photos'::text)),
  CONSTRAINT "listing_photo_quarantine_dates_check" CHECK ((((quarantined_at IS NULL) AND (delete_after IS NULL)) OR ((quarantined_at IS NOT NULL) AND (delete_after IS
    NOT NULL) AND (delete_after >= (quarantined_at + '7 days'::interval))))),
  CONSTRAINT "listing_photo_quarantine_original_path_check1" CHECK (("left"(original_path, 1) <> '/'::text)),
  CONSTRAINT "listing_photo_quarantine_original_path_check" CHECK ((length(btrim(original_path)) > 0)),
  CONSTRAINT "listing_photo_quarantine_paths_differ" CHECK ((original_path <> quarantine_path)),
  CONSTRAINT "listing_photo_quarantine_pkey" PRIMARY KEY (id),
  CONSTRAINT "listing_photo_quarantine_quarantine_path_check1" CHECK (("left"(quarantine_path, 1) <> '/'::text)),
  CONSTRAINT "listing_photo_quarantine_quarantine_path_check" CHECK ((length(btrim(quarantine_path)) > 0)),
  CONSTRAINT "listing_photo_quarantine_status_check"
    CHECK
    ((status = ANY (ARRAY['detected'::text, 'quarantining'::text, 'quarantined'::text, 'restoring'::text, 'restored'::text, 'deleting'::text, 'deleted'::text, 'cancelled'::text])))
);

ALTER TABLE "public"."listing_photo_quarantine"
  ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX listing_photo_quarantine_active_original_idx ON public.listing_photo_quarantine USING btree (bucket_id, original_path)
  WHERE (status <> ALL (ARRAY['restored'::text, 'deleted'::text, 'cancelled'::text]));

CREATE INDEX listing_photo_quarantine_delete_after_idx ON public.listing_photo_quarantine USING btree (delete_after, id)
  WHERE (status = 'quarantined'::text);

CREATE UNIQUE INDEX listing_photo_quarantine_destination_idx ON public.listing_photo_quarantine USING btree (bucket_id, quarantine_path);

CREATE INDEX listing_photo_quarantine_due_idx ON public.listing_photo_quarantine USING btree (next_attempt_at, id)
  WHERE (status = ANY (ARRAY['detected'::text, 'quarantining'::text, 'quarantined'::text, 'restoring'::text, 'deleting'::text]));

COMMENT ON COLUMN "public"."listing_photo_quarantine"."delete_after" IS 'Earliest eligible permanent-deletion time; at least seven days after quarantine. The worker must recheck database references before deletion.';

COMMENT ON COLUMN "public"."listing_photo_quarantine"."quarantine_path" IS 'Private quarantine destination, persisted before the Storage move starts.';

COMMENT ON TABLE "public"."listing_photo_quarantine" IS 'Tracks orphaned listing photo objects through quarantine, restoration, cancellation, and permanent deletion.';

REVOKE ALL ON TABLE "public"."listing_photo_quarantine" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."listing_photo_quarantine" TO "postgres";

REVOKE ALL ON TABLE "public"."listing_photo_quarantine" FROM "service_role";

GRANT INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."listing_photo_quarantine" TO "service_role";

REVOKE ALL ON TABLE "public"."listing_photo_quarantine" FROM "anon", "authenticated";

REVOKE ALL ON SEQUENCE "public"."listing_photo_quarantine_id_seq" FROM "anon";

REVOKE ALL ON SEQUENCE "public"."listing_photo_quarantine_id_seq" FROM "authenticated";

REVOKE ALL ON SEQUENCE "public"."listing_photo_quarantine_id_seq" FROM "service_role";
