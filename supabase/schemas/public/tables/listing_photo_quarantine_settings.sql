CREATE TABLE "public"."listing_photo_quarantine_settings" (
  "id"                           smallint                 NOT NULL DEFAULT 1,
  "automatic_quarantine_enabled" boolean                  NOT NULL DEFAULT false,
  "permanent_deletion_enabled"   boolean                  NOT NULL DEFAULT false,
  "updated_at"                   timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "listing_photo_quarantine_settings_id_check" CHECK ((id = 1)),
  CONSTRAINT "listing_photo_quarantine_settings_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."listing_photo_quarantine_settings"
  ENABLE ROW LEVEL SECURITY;

COMMENT ON COLUMN "public"."listing_photo_quarantine_settings"."automatic_quarantine_enabled" IS 'When false, reconciliation must not create new quarantine operations or move new objects into quarantine. Recovery remains available.';

COMMENT ON COLUMN "public"."listing_photo_quarantine_settings"."permanent_deletion_enabled" IS 'When false, quarantined objects must be retained. Recovery remains available.';

COMMENT ON TABLE "public"."listing_photo_quarantine_settings" IS 'Singleton safety controls for automated listing photo quarantine and permanent deletion.';

REVOKE ALL ON TABLE "public"."listing_photo_quarantine_settings" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."listing_photo_quarantine_settings" TO "postgres";

REVOKE ALL ON TABLE "public"."listing_photo_quarantine_settings" FROM "service_role";

GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."listing_photo_quarantine_settings" TO "service_role";

REVOKE ALL ON TABLE "public"."listing_photo_quarantine_settings" FROM "anon", "authenticated";
