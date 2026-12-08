CREATE TABLE "public"."request_action_tokens" (
  "id"             uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "reservation_id" uuid                     NOT NULL,
  "token_hash"     text                     NOT NULL,
  "action"         text                     NOT NULL,
  "expires_at"     timestamp with time zone NOT NULL,
  "consumed_at"    timestamp with time zone,
  "created_at"     timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "request_action_tokens_action_check" CHECK ((action = ANY (ARRAY['view'::text, 'cancel'::text]))),
  CONSTRAINT "request_action_tokens_pkey" PRIMARY KEY (id),
  CONSTRAINT "request_action_tokens_reservation_id_fkey" FOREIGN KEY (reservation_id) REFERENCES public.cleat_reservations(id) ON DELETE CASCADE,
  CONSTRAINT "request_action_tokens_token_hash_key" UNIQUE (token_hash)
);

ALTER TABLE "public"."request_action_tokens"
  ENABLE ROW LEVEL SECURITY;

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."request_action_tokens" TO "service_role";

REVOKE ALL ON TABLE "public"."request_action_tokens" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."request_action_tokens" TO "postgres";

REVOKE ALL ON TABLE "public"."request_action_tokens" FROM "anon", "authenticated";
