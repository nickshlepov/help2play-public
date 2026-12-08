CREATE TABLE "public"."parent_contacts" (
  "user_id"    uuid                     NOT NULL,
  "phone"      text,
  "team"       text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  "first_name" text                     NOT NULL,
  "last_name"  text,
  CONSTRAINT "parent_contacts_first_name_not_empty" CHECK ((length(TRIM(BOTH FROM first_name)) > 0)),
  CONSTRAINT "parent_contacts_phone_check" CHECK (((phone IS NULL) OR (char_length(phone) <= 30))),
  CONSTRAINT "parent_contacts_pkey" PRIMARY KEY (user_id),
  CONSTRAINT "parent_contacts_team_check" CHECK (((team IS NULL) OR (char_length(team) <= 50))),
  CONSTRAINT "parent_contacts_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);

ALTER TABLE "public"."parent_contacts"
  ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER parent_contacts_set_updated_at
  BEFORE UPDATE ON public.parent_contacts
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE POLICY "Users can create own profile" ON "public"."parent_contacts"
  FOR INSERT
  TO "authenticated"
  WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "Users can read own profile" ON "public"."parent_contacts"
  FOR SELECT
  TO "authenticated"
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can update own profile" ON "public"."parent_contacts"
  FOR UPDATE
  TO "authenticated"
  USING ((auth.uid() = user_id))
  WITH CHECK ((auth.uid() = user_id));

REVOKE ALL ON TABLE "public"."parent_contacts" FROM "authenticated";

GRANT INSERT, SELECT, UPDATE ON TABLE "public"."parent_contacts" TO "authenticated";

REVOKE ALL ON TABLE "public"."parent_contacts" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."parent_contacts" TO "postgres";

REVOKE ALL ON TABLE "public"."parent_contacts" FROM "service_role";

GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLE "public"."parent_contacts" TO "service_role";

REVOKE ALL ON TABLE "public"."parent_contacts" FROM "anon";
