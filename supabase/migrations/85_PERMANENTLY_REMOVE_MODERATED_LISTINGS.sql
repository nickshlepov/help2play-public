BEGIN;

-- Help2Play 1.0
-- Permanently remove listings selected by an administrator.
--
-- Temporary moderation hiding remains unchanged.
-- Only the explicit "remove_listing" decision sets
-- restriction_removed_at, which is enforced by existing RLS policies.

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

    IF NOT EXISTS (
        SELECT 1 FROM public.help2play_admin_users
        WHERE user_id = v_admin_id
    ) THEN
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

    IF p_account_action = 'warning'
       AND NULLIF(btrim(p_warning_text), '') IS NULL THEN
        RAISE EXCEPTION 'Warning text is required.' USING ERRCODE = '22023';
    END IF;

    IF p_account_action = 'temporary_suspension'
       AND (
           p_restriction_starts_at IS NULL
           OR p_restriction_expires_at IS NULL
           OR p_restriction_expires_at <= p_restriction_starts_at
       ) THEN
        RAISE EXCEPTION 'A valid suspension start and expiry are required.' USING ERRCODE = '22023';
    END IF;

    SELECT *
      INTO v_report
      FROM public.help2play_reports
     WHERE id = p_report_id
     FOR UPDATE;

    IF NOT FOUND OR v_report.status NOT IN ('open', 'reviewing') THEN
        RAISE EXCEPTION 'Report not found or already closed.' USING ERRCODE = 'P0002';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM public.help2play_moderation_decisions
         WHERE report_id = p_report_id
    ) THEN
        RAISE EXCEPTION 'A moderation decision already exists for this report.' USING ERRCODE = '23505';
    END IF;

    -- Resolve the account affected by this report where identifiable.
    CASE v_report.target_type
      WHEN 'user' THEN
        v_target_user_id := v_report.target_id;

      WHEN 'listing', 'photo' THEN
        SELECT owner_id
          INTO v_target_user_id
          FROM public.cleat_listings
         WHERE id = v_report.listing_id;

      WHEN 'message' THEN
        SELECT sender_id
          INTO v_target_user_id
          FROM public.cleat_messages
         WHERE id = v_report.target_id;

      WHEN 'request' THEN
        SELECT CASE
                 WHEN v_report.reporter_id = l.owner_id THEN r.requester_id
                 ELSE l.owner_id
               END
          INTO v_target_user_id
          FROM public.cleat_reservations r
          JOIN public.cleat_listings l ON l.id = r.listing_id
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
        report_id,
        target_user_id,
        admin_user_id,
        content_action,
        account_action,
        rationale,
        warning_text,
        restriction_starts_at,
        restriction_expires_at,
        operational_status,
        operational_notes,
        email_status,
        auth_status
    )
    VALUES (
        p_report_id,
        v_target_user_id,
        v_admin_id,
        p_content_action,
        p_account_action,
        btrim(p_rationale),
        NULLIF(btrim(p_warning_text), ''),
        p_restriction_starts_at,
        p_restriction_expires_at,
        CASE
            WHEN p_account_action IN ('temporary_suspension', 'permanent_ban') THEN 'pending'
            ELSE 'not_required'
        END,
        NULLIF(btrim(p_operational_notes), ''),
        CASE WHEN p_account_action = 'none' THEN 'not_required' ELSE 'pending' END,
        CASE
            WHEN p_account_action IN ('temporary_suspension', 'permanent_ban') THEN 'pending'
            ELSE 'not_required'
        END
    )
    RETURNING * INTO v_decision;

    IF p_content_action = 'remove_listing' THEN

        -- Permanent removal: applies to the owner and every other account.
        -- Existing RLS policies also prevent access to its listing photos.
        UPDATE public.cleat_listings
           SET moderation_hidden_at = COALESCE(moderation_hidden_at, now()),
               restriction_removed_at = COALESCE(restriction_removed_at, now())
         WHERE id = v_report.listing_id;

    ELSIF p_content_action = 'remove_message' THEN

        SELECT message
          INTO v_original_message
          FROM public.cleat_messages
         WHERE id = v_report.target_id
         FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Message not found.' USING ERRCODE = 'P0002';
        END IF;

        INSERT INTO public.help2play_moderation_message_evidence (
            message_id,
            original_message,
            removed_by,
            report_id
        )
        VALUES (
            v_report.target_id,
            v_original_message,
            v_admin_id,
            p_report_id
        );

        UPDATE public.cleat_messages
           SET message = 'This message has been removed by a moderator.',
               moderation_removed_at = now()
         WHERE id = v_report.target_id;

    END IF;

    UPDATE public.help2play_reports
       SET status = 'actioned',
           reviewed_at = now(),
           reviewed_by = v_admin_id,
           resolution_note = left(btrim(p_rationale), 1000)
     WHERE id = p_report_id;

    INSERT INTO public.help2play_admin_audit_log (
        admin_user_id,
        action,
        target_type,
        target_id,
        details
    )
    VALUES (
        v_admin_id,
        'moderation.decision.recorded',
        'report',
        p_report_id,
        jsonb_build_object(
            'decision_id', v_decision.id,
            'content_action', p_content_action,
            'account_action', p_account_action,
            'target_user_id', v_target_user_id,
            'rationale', btrim(p_rationale)
        )
    );

    RETURN v_decision;
END;
$function$;

COMMIT;