-- Help2Play 1.0 moderation decisions and message evidence.
-- Additive only: preserves existing report, listing, audit and exchange records.

BEGIN;

CREATE TABLE public.help2play_moderation_decisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    report_id uuid NOT NULL UNIQUE
        REFERENCES public.help2play_reports(id) ON DELETE RESTRICT,
    target_user_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
    admin_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    content_action text NOT NULL CHECK (content_action IN ('none', 'remove_listing', 'remove_message')),
    account_action text NOT NULL CHECK (account_action IN ('none', 'warning', 'temporary_suspension', 'permanent_ban')),
    rationale text NOT NULL CHECK (char_length(btrim(rationale)) BETWEEN 1 AND 2000),
    warning_text text CHECK (warning_text IS NULL OR char_length(warning_text) <= 2000),
    decided_at timestamptz NOT NULL DEFAULT now(),
    restriction_starts_at timestamptz,
    restriction_expires_at timestamptz,
    restriction_lifted_at timestamptz,
    operational_status text NOT NULL DEFAULT 'pending'
        CHECK (operational_status IN ('not_required', 'pending', 'in_progress', 'completed', 'failed', 'exception')),
    operational_notes text CHECK (operational_notes IS NULL OR char_length(operational_notes) <= 2000),
    email_status text NOT NULL DEFAULT 'not_required'
        CHECK (email_status IN ('not_required', 'pending', 'sent', 'failed')),
    auth_status text NOT NULL DEFAULT 'not_required'
        CHECK (auth_status IN ('not_required', 'pending', 'applied', 'lifted', 'failed')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (
      (account_action = 'temporary_suspension' AND restriction_expires_at IS NOT NULL AND restriction_starts_at IS NOT NULL AND restriction_expires_at > restriction_starts_at)
      OR (account_action <> 'temporary_suspension' AND restriction_expires_at IS NULL)
    ),
    CHECK (account_action <> 'warning' OR warning_text IS NOT NULL)
);

CREATE INDEX help2play_moderation_decisions_target_user
    ON public.help2play_moderation_decisions(target_user_id, decided_at DESC)
    WHERE target_user_id IS NOT NULL;

ALTER TABLE public.help2play_moderation_decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.help2play_moderation_decisions FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON public.help2play_moderation_decisions TO service_role;

-- Store the original message separately; ordinary participants never receive it.
CREATE TABLE public.help2play_moderation_message_evidence (
    message_id uuid PRIMARY KEY REFERENCES public.cleat_messages(id) ON DELETE RESTRICT,
    original_message text NOT NULL,
    removed_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    removed_at timestamptz NOT NULL DEFAULT now(),
    report_id uuid NOT NULL REFERENCES public.help2play_reports(id) ON DELETE RESTRICT
);
ALTER TABLE public.help2play_moderation_message_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.help2play_moderation_message_evidence FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.help2play_moderation_message_evidence TO service_role;

ALTER TABLE public.cleat_messages ADD COLUMN moderation_removed_at timestamptz;
COMMENT ON COLUMN public.cleat_messages.moderation_removed_at IS
  'When set, message body is replaced with the standard moderator-removal placeholder; original is preserved in restricted moderation evidence.';

-- Expand notification event types without changing existing notification rows.
ALTER TABLE public.help2play_admin_notifications
    DROP CONSTRAINT IF EXISTS help2play_admin_notifications_event_type_check;
ALTER TABLE public.help2play_admin_notifications
    ADD CONSTRAINT help2play_admin_notifications_event_type_check
    CHECK (event_type IN ('listing_auto_hidden', 'safety_concern_reported'));
ALTER TABLE public.help2play_admin_notifications
    ALTER COLUMN listing_id DROP NOT NULL;

-- Persist urgent safety events in the admin queue. The application also sends
-- an immediate email alert; this row is the durable in-app record, not the alert.
CREATE OR REPLACE FUNCTION public.enqueue_help2play_safety_report()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF NEW.reason = 'safety_concern' THEN
    INSERT INTO public.help2play_admin_notifications(event_type, listing_id, triggering_report_id)
    VALUES ('safety_concern_reported', NEW.listing_id, NEW.id);
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.enqueue_help2play_safety_report() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER help2play_reports_safety_alert_queue
  AFTER INSERT ON public.help2play_reports
  FOR EACH ROW EXECUTE FUNCTION public.enqueue_help2play_safety_report();

-- One transaction records the decision, applies database-backed content action,
-- updates report status, and appends the audit record.
CREATE OR REPLACE FUNCTION public.admin_record_help2play_moderation_decision(
    p_report_id uuid,
    p_content_action text,
    p_account_action text,
    p_rationale text,
    p_warning_text text DEFAULT NULL,
    p_restriction_starts_at timestamptz DEFAULT NULL,
    p_restriction_expires_at timestamptz DEFAULT NULL,
    p_operational_notes text DEFAULT NULL
)
RETURNS public.help2play_moderation_decisions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
    v_admin_id uuid := auth.uid();
    v_report public.help2play_reports%ROWTYPE;
    v_target_user_id uuid;
    v_decision public.help2play_moderation_decisions%ROWTYPE;
    v_original_message text;
BEGIN
    IF v_admin_id IS NULL OR auth.jwt() ->> 'aal' IS DISTINCT FROM 'aal2' THEN
        RAISE EXCEPTION 'Administrator AAL2 verification required.' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.help2play_admin_users WHERE user_id = v_admin_id) THEN
        RAISE EXCEPTION 'Administrator access required.' USING ERRCODE = '42501';
    END IF;
    IF p_content_action NOT IN ('none', 'remove_listing', 'remove_message') THEN
        RAISE EXCEPTION 'Invalid content action.' USING ERRCODE = '22023';
    END IF;
    IF p_account_action NOT IN ('none', 'warning', 'temporary_suspension', 'permanent_ban') THEN
        RAISE EXCEPTION 'Invalid account action.' USING ERRCODE = '22023';
    END IF;
    IF p_rationale IS NULL OR char_length(btrim(p_rationale)) NOT BETWEEN 1 AND 2000 THEN
        RAISE EXCEPTION 'A rationale of 1 to 2000 characters is required.' USING ERRCODE = '22023';
    END IF;
    IF p_account_action = 'warning' AND NULLIF(btrim(p_warning_text), '') IS NULL THEN
        RAISE EXCEPTION 'Warning text is required.' USING ERRCODE = '22023';
    END IF;
    IF p_account_action = 'temporary_suspension' AND
       (p_restriction_starts_at IS NULL OR p_restriction_expires_at IS NULL OR p_restriction_expires_at <= p_restriction_starts_at) THEN
        RAISE EXCEPTION 'A valid suspension start and expiry are required.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_report FROM public.help2play_reports WHERE id = p_report_id FOR UPDATE;
    IF NOT FOUND OR v_report.status NOT IN ('open', 'reviewing') THEN
        RAISE EXCEPTION 'Report not found or already closed.' USING ERRCODE = 'P0002';
    END IF;
    IF EXISTS (SELECT 1 FROM public.help2play_moderation_decisions WHERE report_id = p_report_id) THEN
        RAISE EXCEPTION 'A moderation decision already exists for this report.' USING ERRCODE = '23505';
    END IF;

    -- Resolve the account affected by this report where the target is identifiable.
    CASE v_report.target_type
      WHEN 'user' THEN v_target_user_id := v_report.target_id;
      WHEN 'listing', 'photo' THEN
        SELECT owner_id INTO v_target_user_id FROM public.cleat_listings WHERE id = v_report.listing_id;
      WHEN 'message' THEN
        SELECT sender_id INTO v_target_user_id FROM public.cleat_messages WHERE id = v_report.target_id;
      WHEN 'request' THEN
        SELECT CASE WHEN v_report.reporter_id = l.owner_id THEN r.requester_id ELSE l.owner_id END
          INTO v_target_user_id
          FROM public.cleat_reservations r JOIN public.cleat_listings l ON l.id = r.listing_id
         WHERE r.id = v_report.target_id;
    END CASE;

    IF p_account_action <> 'none' AND v_target_user_id IS NULL THEN
        RAISE EXCEPTION 'The affected account could not be identified for this report.' USING ERRCODE = '22023';
    END IF;
    IF p_content_action = 'remove_listing' AND v_report.listing_id IS NULL THEN
        RAISE EXCEPTION 'This report is not linked to a listing.' USING ERRCODE = '22023';
    END IF;
    IF p_content_action = 'remove_message' AND v_report.target_type <> 'message' THEN
        RAISE EXCEPTION 'Remove message is only valid for message reports.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.help2play_moderation_decisions (
      report_id, target_user_id, admin_user_id, content_action, account_action,
      rationale, warning_text, restriction_starts_at, restriction_expires_at,
      operational_status, operational_notes, email_status, auth_status
    ) VALUES (
      p_report_id, v_target_user_id, v_admin_id, p_content_action, p_account_action,
      btrim(p_rationale), NULLIF(btrim(p_warning_text), ''),
      p_restriction_starts_at, p_restriction_expires_at,
      CASE WHEN p_account_action IN ('temporary_suspension', 'permanent_ban') THEN 'pending' ELSE 'not_required' END,
      NULLIF(btrim(p_operational_notes), ''),
      CASE WHEN p_account_action = 'none' THEN 'not_required' ELSE 'pending' END,
      CASE WHEN p_account_action IN ('temporary_suspension', 'permanent_ban') THEN 'pending' ELSE 'not_required' END
    ) RETURNING * INTO v_decision;

    IF p_content_action = 'remove_listing' THEN
      UPDATE public.cleat_listings SET moderation_hidden_at = COALESCE(moderation_hidden_at, now())
       WHERE id = v_report.listing_id;
    ELSIF p_content_action = 'remove_message' THEN
      SELECT message INTO v_original_message FROM public.cleat_messages WHERE id = v_report.target_id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Message not found.' USING ERRCODE = 'P0002'; END IF;
      INSERT INTO public.help2play_moderation_message_evidence(message_id, original_message, removed_by, report_id)
      VALUES (v_report.target_id, v_original_message, v_admin_id, p_report_id);
      UPDATE public.cleat_messages
         SET message = 'This message has been removed by a moderator.', moderation_removed_at = now()
       WHERE id = v_report.target_id;
    END IF;

    UPDATE public.help2play_reports
       SET status = 'actioned', reviewed_at = now(), reviewed_by = v_admin_id,
           resolution_note = left(btrim(p_rationale), 1000)
     WHERE id = p_report_id;

    INSERT INTO public.help2play_admin_audit_log(admin_user_id, action, target_type, target_id, details)
    VALUES (v_admin_id, 'moderation.decision.recorded', 'report', p_report_id,
      jsonb_build_object('decision_id', v_decision.id, 'content_action', p_content_action,
        'account_action', p_account_action, 'target_user_id', v_target_user_id,
        'rationale', btrim(p_rationale)));

    RETURN v_decision;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_record_help2play_moderation_decision(uuid, text, text, text, text, timestamptz, timestamptz, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_record_help2play_moderation_decision(uuid, text, text, text, text, timestamptz, timestamptz, text)
  TO authenticated;

COMMIT;
