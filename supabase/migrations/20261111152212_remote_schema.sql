SET local check_function_bodies = off;

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON SEQUENCES FROM "anon";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON SEQUENCES FROM "authenticated";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON SEQUENCES FROM "service_role";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON FUNCTIONS FROM "anon";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON FUNCTIONS FROM "authenticated";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON FUNCTIONS FROM "service_role";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON TABLES FROM "anon";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON TABLES FROM "authenticated";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON TABLES FROM "service_role";

CREATE EXTENSION "pg_cron";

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
  CONSTRAINT "cleat_listings_pkey" PRIMARY KEY (id),
  CONSTRAINT "cleat_listings_status_check" CHECK ((status = ANY (ARRAY['draft'::text, 'available'::text, 'reserved'::text, 'completed'::text, 'withdrawn'::text])))
);

ALTER TABLE "public"."cleat_listings"
  ENABLE ROW LEVEL SECURITY;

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
  CONSTRAINT "cleat_messages_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."cleat_messages"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."cleat_messages" FROM "anon";

CREATE TABLE "public"."cleat_reservations" (
  "id"                                        uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "listing_id"                                uuid                     NOT NULL,
  "requester_id"                              uuid                     NOT NULL,
  "status"                                    text                     NOT NULL DEFAULT 'pending'::text,
  "created_at"                                timestamp with time zone NOT NULL DEFAULT now(),
  "expires_at"                                timestamp with time zone,
  "requester_email"                           text,
  "message"                                   text,
  "reservation_started_at"                    timestamp with time zone,
  "extension_count"                           integer                  NOT NULL DEFAULT 0,
  "owner_confirmed_at"                        timestamp with time zone,
  "requester_confirmed_at"                    timestamp with time zone,
  "requester_last_read_at"                    timestamp with time zone,
  "owner_last_read_at"                        timestamp with time zone,
  "owner_notification_sent_at"                timestamp with time zone,
  "requester_acceptance_notification_sent_at" timestamp with time zone,
  CONSTRAINT "cleat_reservations_email_valid_length"
    CHECK (((requester_email IS NULL) OR ((char_length(TRIM(BOTH FROM requester_email)) >= 3) AND (char_length(TRIM(BOTH FROM requester_email)) <= 254)))),
  CONSTRAINT "cleat_reservations_extension_count_check" CHECK ((extension_count = ANY (ARRAY[0, 1]))),
  CONSTRAINT "cleat_reservations_message_check" CHECK (((message IS NULL) OR (char_length(message) <= 500))),
  CONSTRAINT "cleat_reservations_pkey" PRIMARY KEY (id),
  CONSTRAINT "cleat_reservations_status_check"
    CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'declined'::text, 'cancelled'::text, 'completed'::text, 'expired'::text])))
);

ALTER TABLE "public"."cleat_reservations"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."cleat_reservations" FROM "anon";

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

REVOKE ALL ON TABLE "public"."listing_photo_cleanup_queue" FROM "anon", "authenticated";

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

REVOKE ALL ON TABLE "public"."listing_photo_quarantine_settings" FROM "anon", "authenticated";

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

REVOKE ALL ON TABLE "public"."listing_photo_quarantine" FROM "anon", "authenticated";

CREATE TABLE "public"."listing_photos" (
  "id"           uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "listing_id"   uuid                     NOT NULL,
  "storage_path" text                     NOT NULL,
  "created_at"   timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "listing_photos_pkey" PRIMARY KEY (id),
  CONSTRAINT "listing_photos_storage_path_key" UNIQUE (storage_path)
);

ALTER TABLE "public"."listing_photos"
  ENABLE ROW LEVEL SECURITY;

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
  CONSTRAINT "parent_contacts_team_check" CHECK (((team IS NULL) OR (char_length(team) <= 50)))
);

ALTER TABLE "public"."parent_contacts"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."parent_contacts" FROM "anon";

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
  CONSTRAINT "request_action_tokens_token_hash_key" UNIQUE (token_hash)
);

ALTER TABLE "public"."request_action_tokens"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."request_action_tokens" FROM "anon", "authenticated";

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
  CONSTRAINT "request_email_verifications_message_check" CHECK (((message IS NULL) OR (length(message) <= 500))),
  CONSTRAINT "request_email_verifications_pkey" PRIMARY KEY (id),
  CONSTRAINT "request_email_verifications_requester_email_check" CHECK (((length(btrim(requester_email)) >= 3) AND (length(btrim(requester_email)) <= 254))),
  CONSTRAINT "request_email_verifications_token_hash_key" UNIQUE (token_hash)
);

ALTER TABLE "public"."request_email_verifications"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."request_email_verifications" FROM "anon", "authenticated";

REVOKE ALL ON SEQUENCE "public"."listing_photo_cleanup_queue_id_seq" FROM "anon";

REVOKE ALL ON SEQUENCE "public"."listing_photo_cleanup_queue_id_seq" FROM "authenticated";

REVOKE ALL ON SEQUENCE "public"."listing_photo_cleanup_queue_id_seq" FROM "service_role";

REVOKE ALL ON SEQUENCE "public"."listing_photo_quarantine_id_seq" FROM "anon";

REVOKE ALL ON SEQUENCE "public"."listing_photo_quarantine_id_seq" FROM "authenticated";

REVOKE ALL ON SEQUENCE "public"."listing_photo_quarantine_id_seq" FROM "service_role";

CREATE OR REPLACE FUNCTION public.accept_cleat_request (
  p_reservation_id uuid,
  p_message        text
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$

DECLARE
    v_listing_id uuid;
    v_owner_id uuid;
    v_listing_status text;
    v_request_status text;
    v_now timestamptz := pg_catalog.now();
    v_message text := pg_catalog.btrim(p_message);
    v_other_request record;

BEGIN

    IF v_message IS NULL
       OR pg_catalog.char_length(v_message) < 1
       OR pg_catalog.char_length(v_message) > 500 THEN
        RAISE EXCEPTION
            'Acceptance message must contain 1–500 characters';
    END IF;

    SELECT r.listing_id
    INTO v_listing_id
    FROM public.cleat_reservations r
    WHERE r.id = p_reservation_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Request not found';
    END IF;

    SELECT l.owner_id, l.status
    INTO v_owner_id, v_listing_status
    FROM public.cleat_listings l
    WHERE l.id = v_listing_id
    FOR UPDATE;

    IF NOT FOUND
       OR v_owner_id IS DISTINCT FROM (SELECT auth.uid()) THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    IF v_listing_status <> 'available' THEN
        RAISE EXCEPTION 'Listing is not available';
    END IF;

    SELECT r.status
    INTO v_request_status
    FROM public.cleat_reservations r
    WHERE r.id = p_reservation_id
      AND r.listing_id = v_listing_id
    FOR UPDATE;

    IF NOT FOUND OR v_request_status <> 'pending' THEN
        RAISE EXCEPTION 'Request is not pending';
    END IF;

    -- Accept the chosen request.
    -- No automatic reservation expiry.

    UPDATE public.cleat_reservations
    SET status = 'accepted',
        reservation_started_at = v_now
    WHERE id = p_reservation_id;

    -- Automatically decline competing requests and record
    -- the universal unavailability notice for each requester.

    FOR v_other_request IN
        UPDATE public.cleat_reservations
        SET status = 'declined'
        WHERE listing_id = v_listing_id
          AND id <> p_reservation_id
          AND status = 'pending'
        RETURNING id, requester_id
    LOOP
        INSERT INTO public.cleat_messages (
            reservation_id,
            sender_id,
            message_type,
            message
        )
        VALUES (
            v_other_request.id,
            NULL,
            'unavailable',
            'We''re sorry, but these cleats are no longer available. Please check the other listings.'
        );
    END LOOP;

    -- Mark the listing reserved.

    UPDATE public.cleat_listings
    SET status = 'reserved'
    WHERE id = v_listing_id;

    -- Save the mandatory acceptance message atomically.

    INSERT INTO public.cleat_messages (
        reservation_id,
        sender_id,
        message_type,
        message
    )
    VALUES (
        p_reservation_id,
        (SELECT auth.uid()),
        'acceptance',
        v_message
    );

END;

$function$;

REVOKE ALL ON FUNCTION "public"."accept_cleat_request"(uuid, text) FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.can_send_cleat_conversation_message (
  p_reservation_id uuid
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$

    SELECT EXISTS (
        SELECT 1
        FROM public.cleat_reservations AS r
        JOIN public.cleat_listings AS l
            ON l.id = r.listing_id
        WHERE r.id = p_reservation_id
          AND auth.uid() IS NOT NULL
          AND (
              r.requester_id = auth.uid()
              OR l.owner_id = auth.uid()
          )
          AND (
              (
                  r.status = 'pending'
                  AND l.status = 'available'
              )
              OR
              (
                  r.status = 'accepted'
                  AND l.status = 'reserved'
              )
          )
    );

$function$;

REVOKE ALL ON FUNCTION "public"."can_send_cleat_conversation_message"(uuid) FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.cancel_own_cleat_request (
  p_reservation_id uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
DECLARE
  v_requester_id uuid;
  v_status text;
BEGIN
  SELECT r.requester_id, r.status
    INTO v_requester_id, v_status
  FROM public.cleat_reservations r
  WHERE r.id = p_reservation_id
  FOR UPDATE;

  IF NOT FOUND OR v_requester_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  IF v_status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending requests can be cancelled';
  END IF;

  UPDATE public.cleat_reservations
  SET status = 'cancelled'
  WHERE id = p_reservation_id
    AND requester_id = auth.uid()
    AND status = 'pending';
END;
$function$;

REVOKE ALL ON FUNCTION "public"."cancel_own_cleat_request"(uuid) FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.complete_cleat_reservation (
  p_reservation_id uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$

DECLARE
    v_listing_id uuid;
    v_owner_id uuid;
    v_listing_status text;
    v_reservation_status text;
    v_rows integer;

BEGIN

    SELECT r.listing_id
    INTO v_listing_id
    FROM public.cleat_reservations r
    WHERE r.id = p_reservation_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Reservation not found';
    END IF;

    SELECT l.owner_id, l.status
    INTO v_owner_id, v_listing_status
    FROM public.cleat_listings l
    WHERE l.id = v_listing_id
    FOR UPDATE;

    IF NOT FOUND OR v_owner_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    SELECT r.status
    INTO v_reservation_status
    FROM public.cleat_reservations r
    WHERE r.id = p_reservation_id
      AND r.listing_id = v_listing_id
    FOR UPDATE;

    IF NOT FOUND
       OR v_reservation_status <> 'accepted'
       OR v_listing_status <> 'reserved' THEN
        RAISE EXCEPTION 'Reservation is not active';
    END IF;

    UPDATE public.cleat_reservations
    SET status = 'completed'
    WHERE id = p_reservation_id
      AND status = 'accepted';

    GET DIAGNOSTICS v_rows = ROW_COUNT;

    IF v_rows = 0 THEN
        RAISE EXCEPTION 'Reservation is no longer active';
    END IF;

    UPDATE public.cleat_listings
    SET status = 'completed'
    WHERE id = v_listing_id;

END;

$function$;

REVOKE ALL ON FUNCTION "public"."complete_cleat_reservation"(uuid) FROM PUBLIC, "anon", "authenticated", "service_role";

CREATE OR REPLACE FUNCTION public.complete_due_cleat_reservations()
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$

DECLARE
    v_reservation record;
    v_completed_count integer := 0;
    v_now timestamptz := pg_catalog.now();

BEGIN

    FOR v_reservation IN

        SELECT
            r.id,
            r.listing_id
        FROM public.cleat_reservations r
        WHERE r.status = 'accepted'
          AND (
              r.owner_confirmed_at IS NOT NULL
              OR r.requester_confirmed_at IS NOT NULL
          )
          AND LEAST(
              COALESCE(r.owner_confirmed_at, 'infinity'::timestamptz),
              COALESCE(r.requester_confirmed_at, 'infinity'::timestamptz)
          ) <= v_now - interval '72 hours'
        ORDER BY r.created_at

    LOOP

        -- Lock listing first.
        PERFORM 1
        FROM public.cleat_listings l
        WHERE l.id = v_reservation.listing_id
          AND l.status = 'reserved'
        FOR UPDATE;

        IF NOT FOUND THEN
            CONTINUE;
        END IF;

        -- Recheck and lock reservation.
        PERFORM 1
        FROM public.cleat_reservations r
        WHERE r.id = v_reservation.id
          AND r.status = 'accepted'
          AND (
              r.owner_confirmed_at IS NOT NULL
              OR r.requester_confirmed_at IS NOT NULL
          )
          AND LEAST(
              COALESCE(r.owner_confirmed_at, 'infinity'::timestamptz),
              COALESCE(r.requester_confirmed_at, 'infinity'::timestamptz)
          ) <= pg_catalog.now() - interval '72 hours'
        FOR UPDATE;

        IF NOT FOUND THEN
            CONTINUE;
        END IF;

        UPDATE public.cleat_reservations
        SET status = 'completed'
        WHERE id = v_reservation.id
          AND status = 'accepted';

        IF FOUND THEN

            UPDATE public.cleat_listings
            SET status = 'completed',
                updated_at = pg_catalog.now()
            WHERE id = v_reservation.listing_id
              AND status = 'reserved';

            INSERT INTO public.cleat_messages (
                reservation_id,
                sender_id,
                message_type,
                message
            )
            VALUES (
                v_reservation.id,
                NULL,
                'handover',
                'One participant confirmed the handover. The 72-hour confirmation period has ended, and this exchange is now completed.'
            );

            v_completed_count := v_completed_count + 1;

        END IF;

    END LOOP;

    RETURN v_completed_count;

END;

$function$;

REVOKE ALL ON FUNCTION "public"."complete_due_cleat_reservations"() FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.confirm_cleat_handover (
  p_reservation_id uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$

DECLARE
    v_user_id uuid := auth.uid();
    v_listing_id uuid;
    v_owner_id uuid;
    v_requester_id uuid;
    v_listing_status text;
    v_reservation_status text;
    v_owner_confirmed_at timestamptz;
    v_requester_confirmed_at timestamptz;
    v_now timestamptz := pg_catalog.now();
    v_message text;

BEGIN

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    -- Identify listing.
    SELECT r.listing_id
    INTO v_listing_id
    FROM public.cleat_reservations r
    WHERE r.id = p_reservation_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Reservation not found';
    END IF;

    -- Lock listing first.
    SELECT l.owner_id, l.status
    INTO v_owner_id, v_listing_status
    FROM public.cleat_listings l
    WHERE l.id = v_listing_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Listing not found';
    END IF;

    -- Lock reservation.
    SELECT
        r.requester_id,
        r.status,
        r.owner_confirmed_at,
        r.requester_confirmed_at
    INTO
        v_requester_id,
        v_reservation_status,
        v_owner_confirmed_at,
        v_requester_confirmed_at
    FROM public.cleat_reservations r
    WHERE r.id = p_reservation_id
      AND r.listing_id = v_listing_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Reservation not found';
    END IF;

    -- Verify participant.
    IF v_user_id IS DISTINCT FROM v_owner_id
       AND v_user_id IS DISTINCT FROM v_requester_id THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    -- Verify active exchange.
    IF v_reservation_status <> 'accepted'
       OR v_listing_status <> 'reserved' THEN
        RAISE EXCEPTION 'Reservation is not active';
    END IF;

    -- Do not accept confirmation after the 72-hour deadline.
    IF (
        v_owner_confirmed_at IS NOT NULL
        OR v_requester_confirmed_at IS NOT NULL
    )
    AND LEAST(
        COALESCE(v_owner_confirmed_at, 'infinity'::timestamptz),
        COALESCE(v_requester_confirmed_at, 'infinity'::timestamptz)
    ) <= v_now - interval '72 hours' THEN

        RAISE EXCEPTION 'The confirmation period has ended';

    END IF;

    -- Record owner's confirmation.
    IF v_user_id = v_owner_id THEN

        IF v_owner_confirmed_at IS NOT NULL THEN
            RAISE EXCEPTION 'You have already confirmed handover';
        END IF;

        UPDATE public.cleat_reservations
        SET owner_confirmed_at = v_now
        WHERE id = p_reservation_id;

        v_owner_confirmed_at := v_now;

        v_message := 'The owner has confirmed that the cleats have been handed over.';

    ELSE

        IF v_requester_confirmed_at IS NOT NULL THEN
            RAISE EXCEPTION 'You have already confirmed handover';
        END IF;

        UPDATE public.cleat_reservations
        SET requester_confirmed_at = v_now
        WHERE id = p_reservation_id;

        v_requester_confirmed_at := v_now;

        v_message := 'The requester has confirmed receipt of the cleats.';

    END IF;

    -- Record confirmation notification.
    INSERT INTO public.cleat_messages (
        reservation_id,
        sender_id,
        message_type,
        message
    )
    VALUES (
        p_reservation_id,
        v_user_id,
        'handover',
        v_message
    );

    -- If both participants have confirmed, complete immediately.
    IF v_owner_confirmed_at IS NOT NULL
       AND v_requester_confirmed_at IS NOT NULL THEN

        UPDATE public.cleat_reservations
        SET status = 'completed'
        WHERE id = p_reservation_id
          AND status = 'accepted';

        UPDATE public.cleat_listings
        SET status = 'completed',
            updated_at = v_now
        WHERE id = v_listing_id
          AND status = 'reserved';

        INSERT INTO public.cleat_messages (
            reservation_id,
            sender_id,
            message_type,
            message
        )
        VALUES (
            p_reservation_id,
            NULL,
            'handover',
            'Both participants have confirmed the handover. This exchange is now completed.'
        );

    END IF;

END;

$function$;

REVOKE ALL ON FUNCTION "public"."confirm_cleat_handover"(uuid) FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.create_rate_limited_cleat_request (
  p_listing_id uuid,
  p_message    text DEFAULT NULL::text
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$

DECLARE
    v_requester_id uuid;
    v_email text;
    v_listing_owner_id uuid;
    v_listing_status text;
    v_recent_count integer;
    v_reservation_id uuid;

BEGIN

    v_requester_id := auth.uid();

    IF v_requester_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.parent_contacts pc
        WHERE pc.user_id = v_requester_id
          AND pg_catalog.length(
              pg_catalog.btrim(pc.first_name)
          ) > 0
    ) THEN
        RAISE EXCEPTION
            'Complete your Help2Play profile before requesting cleats';
    END IF;

    -- Use the verified account email from Supabase Auth,
    -- not client input.

    SELECT pg_catalog.lower(pg_catalog.btrim(u.email))
    INTO v_email
    FROM auth.users u
    WHERE u.id = v_requester_id
      AND u.email_confirmed_at IS NOT NULL;

    IF NOT FOUND
       OR v_email IS NULL
       OR pg_catalog.length(v_email) < 3
       OR pg_catalog.length(v_email) > 254 THEN
        RAISE EXCEPTION
            'A verified account email is required';
    END IF;

    IF p_message IS NOT NULL
       AND pg_catalog.length(p_message) > 500 THEN
        RAISE EXCEPTION
            'Message must be 500 characters or fewer';
    END IF;

    -- Lock the listing and retrieve its owner and status.

    SELECT l.owner_id, l.status
    INTO v_listing_owner_id, v_listing_status
    FROM public.cleat_listings l
    WHERE l.id = p_listing_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Listing not found';
    END IF;

    -- Prevent owners from requesting their own listings.
    -- This check is enforced by the database, not just the UI.

    IF v_listing_owner_id = v_requester_id THEN
        RAISE EXCEPTION 'You cannot request your own listing';
    END IF;

    IF v_listing_status <> 'available' THEN
        RAISE EXCEPTION 'Listing is not available';
    END IF;

    -- All statuses count, including cancellations and declines.

    SELECT pg_catalog.count(*)::integer
    INTO v_recent_count
    FROM public.cleat_reservations r
    WHERE r.listing_id = p_listing_id
      AND pg_catalog.lower(
          pg_catalog.btrim(r.requester_email)
      ) = v_email
      AND r.created_at >=
          pg_catalog.now() - interval '24 hours';

    IF v_recent_count >= 5 THEN
        RAISE EXCEPTION
            'Request limit reached: maximum 5 requests per listing per email in 24 hours';
    END IF;

    -- Create the reservation.

    INSERT INTO public.cleat_reservations
        (listing_id, requester_id, requester_email, message, status)
    VALUES
        (p_listing_id, v_requester_id, v_email, p_message, 'pending')
    RETURNING id INTO v_reservation_id;

    -- Add the initial request message to the canonical conversation history.

    IF p_message IS NOT NULL
       AND pg_catalog.length(pg_catalog.btrim(p_message)) > 0 THEN

        INSERT INTO public.cleat_messages
            (reservation_id, sender_id, message_type, message)
        VALUES
            (
                v_reservation_id,
                v_requester_id,
                'conversation',
                pg_catalog.btrim(p_message)
            );

    END IF;

    RETURN v_reservation_id;

END;

$function$;

REVOKE ALL ON FUNCTION "public"."create_rate_limited_cleat_request"(uuid, text) FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.get_cleat_conversation_participant_profile (
  p_reservation_id uuid
)
  RETURNS TABLE (
    user_id    uuid,
    first_name text,
    last_name  text,
    team       text
  )
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select
    pc.user_id,
    pc.first_name,
    pc.last_name,
    pc.team
  from public.cleat_reservations r
  join public.cleat_listings l
    on l.id = r.listing_id
  join public.parent_contacts pc
    on pc.user_id = case
      when r.requester_id = auth.uid() then l.owner_id
      else r.requester_id
    end
  where r.id = p_reservation_id
    and auth.uid() is not null
    and (
      r.requester_id = auth.uid()
      or l.owner_id = auth.uid()
    );
$function$;

REVOKE ALL ON FUNCTION "public"."get_cleat_conversation_participant_profile"(uuid) FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.get_my_requested_listing_details()
  RETURNS TABLE (
    listing_id uuid,
    brand      text,
    size       text
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
    SELECT DISTINCT
        l.id,
        l.brand,
        l.size
    FROM public.cleat_reservations r
    JOIN public.cleat_listings l
        ON l.id = r.listing_id
    WHERE r.requester_id = (SELECT auth.uid());
$function$;

REVOKE ALL ON FUNCTION "public"."get_my_requested_listing_details"() FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.is_cleat_message_participant (
  p_reservation_id uuid
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public'
  AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM public.cleat_reservations AS r
        JOIN public.cleat_listings AS l
            ON l.id = r.listing_id
        WHERE r.id = p_reservation_id
          AND auth.uid() IS NOT NULL
          AND (
              r.requester_id = auth.uid()
              OR l.owner_id = auth.uid()
          )
    );
$function$;

REVOKE ALL ON FUNCTION "public"."is_cleat_message_participant"(uuid) FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.mark_cleat_conversation_read (
  p_reservation_id uuid,
  p_message_id     uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
DECLARE
    v_user_id uuid;
    v_message_created_at timestamptz;
    v_is_requester boolean;
    v_is_owner boolean;
BEGIN
    v_user_id := auth.uid();

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    SELECT
        cm.created_at,
        (r.requester_id = v_user_id),
        (l.owner_id = v_user_id)
    INTO
        v_message_created_at,
        v_is_requester,
        v_is_owner
    FROM public.cleat_messages AS cm
    JOIN public.cleat_reservations AS r
        ON r.id = cm.reservation_id
    JOIN public.cleat_listings AS l
        ON l.id = r.listing_id
    WHERE cm.id = p_message_id
      AND cm.reservation_id = p_reservation_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Message not found in this conversation';
    END IF;

    IF NOT v_is_requester AND NOT v_is_owner THEN
        RAISE EXCEPTION 'You are not a participant in this conversation';
    END IF;

    IF v_is_requester THEN
        UPDATE public.cleat_reservations
        SET requester_last_read_at = GREATEST(
            requester_last_read_at,
            v_message_created_at
        )
        WHERE id = p_reservation_id;
    ELSE
        UPDATE public.cleat_reservations
        SET owner_last_read_at = GREATEST(
            owner_last_read_at,
            v_message_created_at
        )
        WHERE id = p_reservation_id;
    END IF;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."mark_cleat_conversation_read"(uuid, uuid) FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.publish_cleat_listing (
  p_listing_id uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$

DECLARE
    v_owner_id uuid;
    v_status text;
    v_photo_count bigint;

BEGIN

    SELECT l.owner_id, l.status
    INTO v_owner_id, v_status
    FROM public.cleat_listings l
    WHERE l.id = p_listing_id
    FOR UPDATE;

    IF NOT FOUND
       OR v_owner_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.parent_contacts pc
        WHERE pc.user_id = v_owner_id
          AND pg_catalog.length(
              pg_catalog.btrim(pc.first_name)
          ) > 0
    ) THEN
        RAISE EXCEPTION
            'Complete your Help2Play profile before publishing a listing';
    END IF;

    IF v_status <> 'draft' THEN
        RAISE EXCEPTION 'Only draft listings can be published';
    END IF;

    SELECT count(*)
    INTO v_photo_count
    FROM public.listing_photos p
    JOIN storage.objects o
        ON o.bucket_id = 'cleat-photos'
       AND o.name = p.storage_path
    WHERE p.listing_id = p_listing_id;

    IF v_photo_count < 1 THEN
        RAISE EXCEPTION
            'At least one uploaded photo is required before publishing';
    END IF;

    UPDATE public.cleat_listings
    SET status = 'available'
    WHERE id = p_listing_id;

END;

$function$;

REVOKE ALL ON FUNCTION "public"."publish_cleat_listing"(uuid) FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.queue_listing_photo_cleanup()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
BEGIN
    INSERT INTO public.listing_photo_cleanup_queue (
        bucket_id,
        object_path,
        listing_id
    )
    SELECT
        'cleat-photos',
        lp.storage_path,
        OLD.id
    FROM public.listing_photos AS lp
    WHERE lp.listing_id = OLD.id
    ON CONFLICT (bucket_id, object_path) DO NOTHING;

    RETURN OLD;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."queue_listing_photo_cleanup"() FROM "anon", "authenticated", "service_role";

CREATE OR REPLACE FUNCTION public.release_cleat_reservation (
  p_reservation_id uuid,
  p_message        text
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$

DECLARE
    v_listing_id uuid;
    v_owner_id uuid;
    v_requester_id uuid;
    v_listing_status text;
    v_reservation_status text;
    v_owner_confirmed_at timestamptz;
    v_requester_confirmed_at timestamptz;
    v_notification text;
    v_rows integer;
    v_user_id uuid := auth.uid();
    v_now timestamptz := pg_catalog.now();

BEGIN

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF p_message IS NULL
       OR pg_catalog.length(pg_catalog.btrim(p_message)) = 0
       OR pg_catalog.length(pg_catalog.btrim(p_message)) > 500 THEN
        RAISE EXCEPTION
            'A personal message between 1 and 500 characters is required';
    END IF;

    -- Read listing ID without locking the reservation.
    SELECT r.listing_id
    INTO v_listing_id
    FROM public.cleat_reservations r
    WHERE r.id = p_reservation_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Reservation not found';
    END IF;

    -- Lock listing first.
    SELECT l.owner_id, l.status
    INTO v_owner_id, v_listing_status
    FROM public.cleat_listings l
    WHERE l.id = v_listing_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Listing not found';
    END IF;

    -- Lock reservation second.
    SELECT
        r.requester_id,
        r.status,
        r.owner_confirmed_at,
        r.requester_confirmed_at
    INTO
        v_requester_id,
        v_reservation_status,
        v_owner_confirmed_at,
        v_requester_confirmed_at
    FROM public.cleat_reservations r
    WHERE r.id = p_reservation_id
      AND r.listing_id = v_listing_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Reservation not found';
    END IF;

    -- Verify participant.
    IF v_user_id IS DISTINCT FROM v_owner_id
       AND v_user_id IS DISTINCT FROM v_requester_id THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    -- Verify active exchange.
    IF v_reservation_status <> 'accepted'
       OR v_listing_status <> 'reserved' THEN
        RAISE EXCEPTION 'Reservation is not active';
    END IF;

    -- Once either participant confirms handover,
    -- cancellation is no longer permitted.
    IF v_owner_confirmed_at IS NOT NULL
       OR v_requester_confirmed_at IS NOT NULL THEN
        RAISE EXCEPTION
            'Handover has already been confirmed. The exchange cannot be cancelled';
    END IF;

    IF v_user_id = v_owner_id THEN
        v_notification :=
            'The owner has cancelled this exchange. The cleats are now available again.';
    ELSE
        v_notification :=
            'The requester has cancelled this exchange. The cleats are now available again.';
    END IF;

    UPDATE public.cleat_reservations
    SET status = 'cancelled'
    WHERE id = p_reservation_id
      AND listing_id = v_listing_id
      AND status = 'accepted';

    GET DIAGNOSTICS v_rows = ROW_COUNT;

    IF v_rows = 0 THEN
        RAISE EXCEPTION 'Reservation is no longer active';
    END IF;

    UPDATE public.cleat_listings
    SET status = 'available',
        updated_at = v_now
    WHERE id = v_listing_id
      AND status = 'reserved';

    GET DIAGNOSTICS v_rows = ROW_COUNT;

    IF v_rows = 0 THEN
        RAISE EXCEPTION 'Listing is no longer reserved';
    END IF;

    -- Automatic cancellation notification.
    INSERT INTO public.cleat_messages (
        reservation_id,
        sender_id,
        message_type,
        message
    )
    VALUES (
        p_reservation_id,
        v_user_id,
        'cancellation',
        v_notification
    );

    -- Personal explanation.
    INSERT INTO public.cleat_messages (
        reservation_id,
        sender_id,
        message_type,
        message
    )
    VALUES (
        p_reservation_id,
        v_user_id,
        'conversation',
        pg_catalog.btrim(p_message)
    );

END;

$function$;

REVOKE ALL ON FUNCTION "public"."release_cleat_reservation"(uuid, text) FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.rls_auto_enable()
  RETURNS event_trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog'
  AS $function$
DECLARE
  cmd record;
  tbl name;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        SELECT c.relname INTO tbl FROM pg_catalog.pg_class c WHERE c.oid = cmd.objid;
        EXECUTE format('alter table if exists %I.%I enable row level security', cmd.schema_name, tbl);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."rls_auto_enable"() FROM "anon", "authenticated", "service_role";

CREATE OR REPLACE FUNCTION public.set_updated_at()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."set_updated_at"() FROM "anon", "authenticated", "service_role";

CREATE OR REPLACE FUNCTION public.update_cleat_listing (
  p_listing_id       uuid,
  p_brand            text,
  p_size             text,
  p_condition        text,
  p_notes            text,
  p_handover_methods text[],
  p_message          text   DEFAULT NULL::text
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$

DECLARE
    v_owner_id uuid;
    v_status text;
    v_reservation_id uuid;
    v_accepted_count integer;
    v_owner_confirmed_at timestamptz;
    v_requester_confirmed_at timestamptz;

BEGIN

    -- Require an authenticated user.
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    -- Validate required fields.
    IF p_size IS NULL OR pg_catalog.btrim(p_size) = '' THEN
        RAISE EXCEPTION 'Size is required';
    END IF;

    IF p_condition IS NULL
       OR p_condition NOT IN (
           'New',
           'Like new',
           'Used — good condition'
       ) THEN
        RAISE EXCEPTION 'Invalid cleat condition';
    END IF;

    -- Validate optional text fields.
    IF p_brand IS NOT NULL
       AND pg_catalog.length(pg_catalog.btrim(p_brand)) > 100 THEN
        RAISE EXCEPTION 'Brand must be 100 characters or fewer';
    END IF;

    IF p_notes IS NOT NULL
       AND pg_catalog.length(pg_catalog.btrim(p_notes)) > 250 THEN
        RAISE EXCEPTION 'Notes must be 250 characters or fewer';
    END IF;

    -- Validate handover methods.
    IF p_handover_methods IS NULL
       OR pg_catalog.cardinality(p_handover_methods) < 1
       OR EXISTS (
           SELECT 1
           FROM pg_catalog.unnest(p_handover_methods) AS method
           WHERE method IS NULL
              OR method NOT IN (
                  'weekday_practice',
                  'weekend_practice',
                  'club_office'
              )
       )
       OR pg_catalog.cardinality(p_handover_methods) <>
          (
              SELECT pg_catalog.count(DISTINCT method)::integer
              FROM pg_catalog.unnest(p_handover_methods) AS method
          ) THEN
        RAISE EXCEPTION 'Invalid handover methods';
    END IF;

    -- Lock the listing and verify ownership.
    SELECT l.owner_id, l.status
    INTO v_owner_id, v_status
    FROM public.cleat_listings AS l
    WHERE l.id = p_listing_id
    FOR UPDATE;

    IF NOT FOUND OR v_owner_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    -- Only available and reserved listings can be edited.
    IF v_status NOT IN ('available', 'reserved') THEN
        RAISE EXCEPTION
            'Only available or reserved listings can be edited';
    END IF;

    -- Reserved listings require a personal explanation.
    IF v_status = 'reserved' THEN

        IF p_message IS NULL
           OR pg_catalog.btrim(p_message) = '' THEN
            RAISE EXCEPTION
                'A personal message is required when editing a reserved listing';
        END IF;

        IF pg_catalog.length(pg_catalog.btrim(p_message)) > 500 THEN
            RAISE EXCEPTION
                'Personal message must be 500 characters or fewer';
        END IF;

        -- Verify exactly one accepted reservation exists.
        SELECT pg_catalog.count(*)::integer
        INTO v_accepted_count
        FROM public.cleat_reservations AS r
        WHERE r.listing_id = p_listing_id
          AND r.status = 'accepted';

        IF v_accepted_count <> 1 THEN
            RAISE EXCEPTION
                'Reserved listing must have exactly one accepted reservation';
        END IF;

        -- Lock the accepted reservation and retrieve confirmations.
        SELECT
            r.id,
            r.owner_confirmed_at,
            r.requester_confirmed_at
        INTO
            v_reservation_id,
            v_owner_confirmed_at,
            v_requester_confirmed_at
        FROM public.cleat_reservations AS r
        WHERE r.listing_id = p_listing_id
          AND r.status = 'accepted'
        FOR UPDATE;

        -- Once either participant confirms handover,
        -- the listing cannot be edited.
        IF v_owner_confirmed_at IS NOT NULL
           OR v_requester_confirmed_at IS NOT NULL THEN
            RAISE EXCEPTION
                'Handover has already been confirmed. The listing cannot be edited';
        END IF;

    END IF;

    -- Update the listing.
    UPDATE public.cleat_listings
    SET brand = NULLIF(pg_catalog.btrim(p_brand), ''),
        size = pg_catalog.btrim(p_size),
        condition = p_condition,
        notes = NULLIF(pg_catalog.btrim(p_notes), ''),
        handover_methods = p_handover_methods,
        updated_at = pg_catalog.now()
    WHERE id = p_listing_id;

    -- Notify the requester when a reserved listing is edited.
    IF v_status = 'reserved' THEN
        INSERT INTO public.cleat_messages (
            reservation_id,
            sender_id,
            message_type,
            message
        )
        VALUES (
            v_reservation_id,
            auth.uid(),
            'conversation',
            pg_catalog.btrim(p_message)
        );
    END IF;

END;

$function$;

REVOKE ALL ON FUNCTION "public"."update_cleat_listing"(uuid, text, text, text, text, text[], text) FROM PUBLIC, "anon", "service_role";

CREATE OR REPLACE FUNCTION public.withdraw_cleat_listing (
  p_listing_id uuid,
  p_message    text DEFAULT NULL::text
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$

DECLARE
    v_owner_id uuid;
    v_listing_status text;
    v_reservation_id uuid;
    v_accepted_count integer;
    v_request record;
    v_owner_confirmed_at timestamptz;
    v_requester_confirmed_at timestamptz;

BEGIN

    -- Require an authenticated user.
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    -- Lock the listing and verify ownership.
    SELECT l.owner_id, l.status
    INTO v_owner_id, v_listing_status
    FROM public.cleat_listings AS l
    WHERE l.id = p_listing_id
    FOR UPDATE;

    IF NOT FOUND
       OR v_owner_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    -- Reject listings that cannot be withdrawn.
    IF v_listing_status IN ('completed', 'withdrawn') THEN
        RAISE EXCEPTION
            'Listing cannot be withdrawn from its current state';
    END IF;

    -- Reserved listings require a personal explanation.
    IF v_listing_status = 'reserved' THEN

        IF p_message IS NULL
           OR pg_catalog.btrim(p_message) = '' THEN
            RAISE EXCEPTION
                'A personal message is required when withdrawing a reserved listing';
        END IF;

        IF pg_catalog.length(pg_catalog.btrim(p_message)) > 500 THEN
            RAISE EXCEPTION
                'Personal message must be 500 characters or fewer';
        END IF;

        -- Verify exactly one accepted reservation exists.
        SELECT pg_catalog.count(*)::integer
        INTO v_accepted_count
        FROM public.cleat_reservations AS r
        WHERE r.listing_id = p_listing_id
          AND r.status = 'accepted';

        IF v_accepted_count <> 1 THEN
            RAISE EXCEPTION
                'Reserved listing must have exactly one accepted reservation';
        END IF;

        -- Lock the accepted reservation.
        SELECT
            r.id,
            r.owner_confirmed_at,
            r.requester_confirmed_at
        INTO
            v_reservation_id,
            v_owner_confirmed_at,
            v_requester_confirmed_at
        FROM public.cleat_reservations AS r
        WHERE r.listing_id = p_listing_id
          AND r.status = 'accepted'
        FOR UPDATE;

        -- Once either participant confirms handover,
        -- the listing cannot be withdrawn.
        IF v_owner_confirmed_at IS NOT NULL
           OR v_requester_confirmed_at IS NOT NULL THEN
            RAISE EXCEPTION
                'Handover has already been confirmed. The listing cannot be withdrawn';
        END IF;

        -- Cancel the accepted reservation.
        UPDATE public.cleat_reservations
        SET status = 'cancelled'
        WHERE id = v_reservation_id;

        -- Insert the automatic cancellation notification.
        INSERT INTO public.cleat_messages (
            reservation_id,
            sender_id,
            message_type,
            message
        )
        VALUES (
            v_reservation_id,
            NULL,
            'cancellation',
            'The owner has withdrawn these cleats and cancelled the exchange.'
        );

        -- Insert the owner's personal explanation.
        INSERT INTO public.cleat_messages (
            reservation_id,
            sender_id,
            message_type,
            message
        )
        VALUES (
            v_reservation_id,
            auth.uid(),
            'conversation',
            pg_catalog.btrim(p_message)
        );

    END IF;

    -- Decline pending requests and record a notice for each.
    FOR v_request IN
        UPDATE public.cleat_reservations
        SET status = 'declined'
        WHERE listing_id = p_listing_id
          AND status = 'pending'
        RETURNING id
    LOOP
        INSERT INTO public.cleat_messages (
            reservation_id,
            sender_id,
            message_type,
            message
        )
        VALUES (
            v_request.id,
            NULL,
            'unavailable',
            'We''re sorry, but these cleats are no longer available. Please check the other listings.'
        );
    END LOOP;

    -- Withdraw the listing.
    UPDATE public.cleat_listings
    SET status = 'withdrawn',
        updated_at = pg_catalog.now()
    WHERE id = p_listing_id;

END;

$function$;

REVOKE ALL ON FUNCTION "public"."withdraw_cleat_listing"(uuid, text) FROM PUBLIC, "anon", "service_role";

ALTER TABLE "public"."cleat_listings"
  ADD CONSTRAINT "cleat_listings_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."cleat_messages"
  ADD CONSTRAINT "cleat_messages_sender_id_fkey" FOREIGN KEY (sender_id) REFERENCES auth.users(id);

ALTER TABLE "public"."cleat_reservations"
  ADD CONSTRAINT "cleat_reservations_listing_id_fkey" FOREIGN KEY (listing_id) REFERENCES public.cleat_listings(id) ON DELETE CASCADE;

ALTER TABLE "public"."cleat_messages"
  ADD CONSTRAINT "cleat_messages_reservation_id_fkey" FOREIGN KEY (reservation_id) REFERENCES public.cleat_reservations(id) ON DELETE CASCADE;

ALTER TABLE "public"."cleat_reservations"
  ADD CONSTRAINT "cleat_reservations_requester_id_fkey" FOREIGN KEY (requester_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."listing_photos"
  ADD CONSTRAINT "listing_photos_listing_id_fkey" FOREIGN KEY (listing_id) REFERENCES public.cleat_listings(id) ON DELETE CASCADE;

ALTER TABLE "public"."parent_contacts"
  ADD CONSTRAINT "parent_contacts_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."request_action_tokens"
  ADD CONSTRAINT "request_action_tokens_reservation_id_fkey" FOREIGN KEY (reservation_id) REFERENCES public.cleat_reservations(id) ON DELETE CASCADE;

ALTER TABLE "public"."request_email_verifications"
  ADD CONSTRAINT "request_email_verifications_listing_id_fkey" FOREIGN KEY (listing_id) REFERENCES public.cleat_listings(id) ON DELETE CASCADE;

CREATE INDEX cleat_listings_owner_id_idx ON public.cleat_listings USING btree (owner_id);

CREATE INDEX cleat_messages_reservation_created_idx ON public.cleat_messages USING btree (reservation_id, created_at);

CREATE INDEX cleat_reservations_listing_email_created_idx ON public.cleat_reservations USING btree (listing_id, lower(TRIM(BOTH FROM requester_email)), created_at DESC)
  WHERE (requester_email IS NOT NULL);

CREATE INDEX cleat_reservations_listing_id_idx ON public.cleat_reservations USING btree (listing_id);

CREATE UNIQUE INDEX cleat_reservations_one_active_email_idx ON public.cleat_reservations USING btree (listing_id, lower(TRIM(BOTH FROM requester_email)))
  WHERE ((requester_email IS NOT NULL) AND (status = ANY (ARRAY['pending'::text, 'accepted'::text])));

CREATE INDEX cleat_reservations_rate_limit_idx ON public.cleat_reservations USING btree (listing_id, lower(btrim(requester_email)), created_at DESC)
  WHERE (requester_email IS NOT NULL);

CREATE INDEX cleat_reservations_requester_id_idx ON public.cleat_reservations USING btree (requester_id);

CREATE INDEX listing_photo_cleanup_queue_pending_idx ON public.listing_photo_cleanup_queue USING btree (next_attempt_at, id)
  WHERE (processed_at IS NULL);

CREATE UNIQUE INDEX listing_photo_quarantine_active_original_idx ON public.listing_photo_quarantine USING btree (bucket_id, original_path)
  WHERE (status <> ALL (ARRAY['restored'::text, 'deleted'::text, 'cancelled'::text]));

CREATE INDEX listing_photo_quarantine_delete_after_idx ON public.listing_photo_quarantine USING btree (delete_after, id)
  WHERE (status = 'quarantined'::text);

CREATE UNIQUE INDEX listing_photo_quarantine_destination_idx ON public.listing_photo_quarantine USING btree (bucket_id, quarantine_path);

CREATE INDEX listing_photo_quarantine_due_idx ON public.listing_photo_quarantine USING btree (next_attempt_at, id)
  WHERE (status = ANY (ARRAY['detected'::text, 'quarantining'::text, 'quarantined'::text, 'restoring'::text, 'deleting'::text]));

CREATE TRIGGER cleat_listings_queue_photo_cleanup
  BEFORE DELETE ON public.cleat_listings
  FOR EACH ROW
  EXECUTE FUNCTION public.queue_listing_photo_cleanup();

CREATE TRIGGER cleat_listings_set_updated_at
  BEFORE UPDATE ON public.cleat_listings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER parent_contacts_set_updated_at
  BEFORE UPDATE ON public.parent_contacts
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

CREATE POLICY "Exchange participants can read messages" ON "public"."cleat_messages"
  FOR SELECT
  TO "authenticated"
  USING (public.is_cleat_message_participant(reservation_id));

CREATE POLICY "Participants can send active conversation messages" ON "public"."cleat_messages"
  FOR INSERT
  TO "authenticated"
  WITH CHECK (((message_type = 'conversation'::text) AND (sender_id = ( SELECT auth.uid() AS uid)) AND public.can_send_cleat_conversation_message(reservation_id)));

CREATE POLICY "Listing owners can view reservations" ON "public"."cleat_reservations"
  FOR SELECT
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.cleat_listings l
  WHERE ((l.id = cleat_reservations.listing_id) AND (l.owner_id = ( SELECT auth.uid() AS uid))))));

CREATE POLICY "Requesters can view their own reservations" ON "public"."cleat_reservations"
  FOR SELECT
  TO "authenticated"
  USING ((requester_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "Owners can add photos to editable listings" ON "public"."listing_photos"
  FOR INSERT
  TO "authenticated"
  WITH CHECK (((EXISTS ( SELECT 1
   FROM public.cleat_listings l
  WHERE ((l.id = listing_photos.listing_id) AND (l.owner_id = ( SELECT auth.uid() AS uid)) AND (l.status = ANY (ARRAY['draft'::text, 'available'::text]))))) AND
    (storage_path ~~ ((((( SELECT auth.uid() AS uid))::text || '/'::text) || (listing_id)::text) || '/%'::text))));

CREATE POLICY "Owners can remove photos from editable listings" ON "public"."listing_photos"
  FOR DELETE
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.cleat_listings l
  WHERE ((l.id = listing_photos.listing_id) AND (l.owner_id = ( SELECT auth.uid() AS uid)) AND (l.status = ANY (ARRAY['draft'::text, 'available'::text]))))));

CREATE POLICY "Owners can view photos for their listings" ON "public"."listing_photos"
  FOR SELECT
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.cleat_listings l
  WHERE ((l.id = listing_photos.listing_id) AND (l.owner_id = ( SELECT auth.uid() AS uid))))));

CREATE POLICY "Public can view photos for available listings" ON "public"."listing_photos"
  FOR SELECT
  TO "anon", "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.cleat_listings l
  WHERE ((l.id = listing_photos.listing_id) AND (l.status = 'available'::text)))));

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

CREATE EVENT TRIGGER "ensure_rls"
  ON ddl_command_end
  WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
  EXECUTE FUNCTION "public"."rls_auto_enable"();

ALTER PUBLICATION "supabase_realtime" ADD TABLE "public"."cleat_messages";

ALTER PUBLICATION "supabase_realtime" ADD TABLE "public"."cleat_reservations";

COMMENT ON COLUMN "public"."listing_photo_quarantine"."delete_after" IS 'Earliest eligible permanent-deletion time; at least seven days after quarantine. The worker must recheck database references before deletion.';

COMMENT ON COLUMN "public"."listing_photo_quarantine"."quarantine_path" IS 'Private quarantine destination, persisted before the Storage move starts.';

COMMENT ON COLUMN "public"."listing_photo_quarantine_settings"."automatic_quarantine_enabled" IS 'When false, reconciliation must not create new quarantine operations or move new objects into quarantine. Recovery remains available.';

COMMENT ON COLUMN "public"."listing_photo_quarantine_settings"."permanent_deletion_enabled" IS 'When false, quarantined objects must be retained. Recovery remains available.';

COMMENT ON EXTENSION "pg_cron" IS 'Job scheduler for PostgreSQL';

COMMENT ON TABLE "public"."listing_photo_quarantine" IS 'Tracks orphaned listing photo objects through quarantine, restoration, cancellation, and permanent deletion.';

COMMENT ON TABLE "public"."listing_photo_quarantine_settings" IS 'Singleton safety controls for automated listing photo quarantine and permanent deletion.';

GRANT EXECUTE ON FUNCTION "public"."accept_cleat_request"(uuid, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."accept_cleat_request"(uuid, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."accept_cleat_request"(uuid, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."can_send_cleat_conversation_message"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."can_send_cleat_conversation_message"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."can_send_cleat_conversation_message"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."cancel_own_cleat_request"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."cancel_own_cleat_request"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."cancel_own_cleat_request"(uuid) TO "postgres";

REVOKE ALL ON FUNCTION "public"."complete_cleat_reservation"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."complete_cleat_reservation"(uuid) TO "postgres";

REVOKE ALL ON FUNCTION "public"."complete_due_cleat_reservations"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."complete_due_cleat_reservations"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."complete_due_cleat_reservations"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."confirm_cleat_handover"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."confirm_cleat_handover"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."confirm_cleat_handover"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."create_rate_limited_cleat_request"(uuid, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."create_rate_limited_cleat_request"(uuid, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."create_rate_limited_cleat_request"(uuid, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_cleat_conversation_participant_profile"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."get_cleat_conversation_participant_profile"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_cleat_conversation_participant_profile"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_my_requested_listing_details"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."get_my_requested_listing_details"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_my_requested_listing_details"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_cleat_message_participant"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."is_cleat_message_participant"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_cleat_message_participant"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."mark_cleat_conversation_read"(uuid, uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."mark_cleat_conversation_read"(uuid, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."mark_cleat_conversation_read"(uuid, uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."publish_cleat_listing"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."publish_cleat_listing"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."publish_cleat_listing"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."queue_listing_photo_cleanup"() TO PUBLIC;

REVOKE ALL ON FUNCTION "public"."queue_listing_photo_cleanup"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."queue_listing_photo_cleanup"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."release_cleat_reservation"(uuid, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."release_cleat_reservation"(uuid, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."release_cleat_reservation"(uuid, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."rls_auto_enable"() TO PUBLIC;

REVOKE ALL ON FUNCTION "public"."rls_auto_enable"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."rls_auto_enable"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_updated_at"() TO PUBLIC;

REVOKE ALL ON FUNCTION "public"."set_updated_at"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_updated_at"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."update_cleat_listing"(uuid, text, text, text, text, text[], text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."update_cleat_listing"(uuid, text, text, text, text, text[], text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."update_cleat_listing"(uuid, text, text, text, text, text[], text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."withdraw_cleat_listing"(uuid, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."withdraw_cleat_listing"(uuid, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."withdraw_cleat_listing"(uuid, text) TO "postgres";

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

REVOKE ALL ON TABLE "public"."cleat_messages" FROM "authenticated";

GRANT INSERT, SELECT ON TABLE "public"."cleat_messages" TO "authenticated";

REVOKE ALL ON TABLE "public"."cleat_messages" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."cleat_messages" TO "postgres";

REVOKE ALL ON TABLE "public"."cleat_messages" FROM "service_role";

GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLE "public"."cleat_messages" TO "service_role";

REVOKE ALL ON TABLE "public"."cleat_reservations" FROM "authenticated";

GRANT SELECT ON TABLE "public"."cleat_reservations" TO "authenticated";

REVOKE ALL ON TABLE "public"."cleat_reservations" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."cleat_reservations" TO "postgres";

REVOKE ALL ON TABLE "public"."cleat_reservations" FROM "service_role";

GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."cleat_reservations" TO "service_role";

REVOKE ALL ON TABLE "public"."listing_photo_cleanup_queue" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."listing_photo_cleanup_queue" TO "postgres";

REVOKE ALL ON TABLE "public"."listing_photo_cleanup_queue" FROM "service_role";

GRANT DELETE, MAINTAIN, SELECT, UPDATE ON TABLE "public"."listing_photo_cleanup_queue" TO "service_role";

REVOKE ALL ON TABLE "public"."listing_photo_quarantine" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."listing_photo_quarantine" TO "postgres";

REVOKE ALL ON TABLE "public"."listing_photo_quarantine" FROM "service_role";

GRANT INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."listing_photo_quarantine" TO "service_role";

REVOKE ALL ON TABLE "public"."listing_photo_quarantine_settings" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."listing_photo_quarantine_settings" TO "postgres";

REVOKE ALL ON TABLE "public"."listing_photo_quarantine_settings" FROM "service_role";

GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."listing_photo_quarantine_settings" TO "service_role";

REVOKE ALL ON TABLE "public"."listing_photos" FROM "anon";

GRANT SELECT ON TABLE "public"."listing_photos" TO "anon";

REVOKE ALL ON TABLE "public"."listing_photos" FROM "authenticated";

GRANT DELETE, INSERT, SELECT ON TABLE "public"."listing_photos" TO "authenticated";

REVOKE ALL ON TABLE "public"."listing_photos" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."listing_photos" TO "postgres";

REVOKE ALL ON TABLE "public"."listing_photos" FROM "service_role";

GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE "public"."listing_photos" TO "service_role";

REVOKE ALL ON TABLE "public"."parent_contacts" FROM "authenticated";

GRANT INSERT, SELECT, UPDATE ON TABLE "public"."parent_contacts" TO "authenticated";

REVOKE ALL ON TABLE "public"."parent_contacts" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."parent_contacts" TO "postgres";

REVOKE ALL ON TABLE "public"."parent_contacts" FROM "service_role";

GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLE "public"."parent_contacts" TO "service_role";

REVOKE ALL ON TABLE "public"."request_action_tokens" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."request_action_tokens" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."request_action_tokens" TO "service_role";

REVOKE ALL ON TABLE "public"."request_email_verifications" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."request_email_verifications" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."request_email_verifications" TO "service_role";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLES TO "anon";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLES TO "authenticated";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLES TO "service_role";

SELECT cron.schedule_in_database('complete-due-cleat-reservations', '*/15 * * * *', 'SELECT public.complete_due_cleat_reservations();', 'postgres', NULL, true);

