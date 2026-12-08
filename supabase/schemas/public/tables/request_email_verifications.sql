CREATE TABLE "public"."request_email_verifications" (
  "id"              uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "listing_id"      uuid                     NOT NULL,
  "requester_email" text                     NOT NULL,
  "message"         text,
  "token_hash"      text                     NOT NULL,
  "expires_at"      timestamp with time zone NOT NULL,
  "verified_at"     timestamp with time zone,
  "consumed_at"     timestamp with time zone,
  "created_at"      timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "request_email_verifications_listing_id_fkey" FOREIGN KEY (listing_id) REFERENCES public.cleat_listings(id) ON DELETE CASCADE,
  CONSTRAINT "request_email_verifications_message_check" CHECK (((message IS NULL) OR (length(message) <= 500))),
  CONSTRAINT "request_email_verifications_pkey" PRIMARY KEY (id),
  CONSTRAINT "request_email_verifications_requester_email_check" CHECK (((length(btrim(requester_email)) >= 3) AND (length(btrim(requester_email)) <= 254))),
  CONSTRAINT "request_email_verifications_token_hash_key" UNIQUE (token_hash)
);

ALTER TABLE "public"."request_email_verifications"
  ENABLE ROW LEVEL SECURITY;

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."request_email_verifications" TO "service_role";

REVOKE ALL ON TABLE "public"."request_email_verifications" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."request_email_verifications" TO "postgres";

REVOKE ALL ON TABLE "public"."request_email_verifications" FROM "anon", "authenticated";
