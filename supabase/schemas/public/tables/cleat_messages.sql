CREATE TABLE "public"."cleat_messages" (
  "id"             uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "reservation_id" uuid                     NOT NULL,
  "sender_id"      uuid,
  "message_type"   text                     NOT NULL DEFAULT 'conversation'::text,
  "message"        text                     NOT NULL,
  "created_at"     timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "cleat_messages_message_check" CHECK (((char_length(TRIM(BOTH FROM message)) >= 1) AND (char_length(TRIM(BOTH FROM message)) <= 500))),
  CONSTRAINT "cleat_messages_message_type_check"
    CHECK ((message_type = ANY (ARRAY['acceptance'::text, 'unavailable'::text, 'conversation'::text, 'cancellation'::text, 'handover'::text]))),
  CONSTRAINT "cleat_messages_pkey" PRIMARY KEY (id),
  CONSTRAINT "cleat_messages_sender_id_fkey" FOREIGN KEY (sender_id) REFERENCES auth.users(id),
  CONSTRAINT "cleat_messages_reservation_id_fkey" FOREIGN KEY (reservation_id) REFERENCES public.cleat_reservations(id) ON DELETE CASCADE
);

ALTER TABLE "public"."cleat_messages"
  ENABLE ROW LEVEL SECURITY;

CREATE INDEX cleat_messages_reservation_created_idx ON public.cleat_messages USING btree (reservation_id, created_at);

CREATE POLICY "Exchange participants can read messages" ON "public"."cleat_messages"
  FOR SELECT
  TO "authenticated"
  USING (public.is_cleat_message_participant(reservation_id));

CREATE POLICY "Participants can send active conversation messages" ON "public"."cleat_messages"
  FOR INSERT
  TO "authenticated"
  WITH CHECK (((message_type = 'conversation'::text) AND (sender_id = ( SELECT auth.uid() AS uid)) AND public.can_send_cleat_conversation_message(reservation_id)));

REVOKE ALL ON TABLE "public"."cleat_messages" FROM "authenticated";

GRANT INSERT, SELECT ON TABLE "public"."cleat_messages" TO "authenticated";

REVOKE ALL ON TABLE "public"."cleat_messages" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."cleat_messages" TO "postgres";

REVOKE ALL ON TABLE "public"."cleat_messages" FROM "service_role";

GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLE "public"."cleat_messages" TO "service_role";

REVOKE ALL ON TABLE "public"."cleat_messages" FROM "anon";
