CREATE OR REPLACE FUNCTION public.admin_update_help2play_report(
    p_report_id uuid,
    p_action text,
    p_resolution_note text DEFAULT NULL
)
RETURNS public.help2play_reports
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_admin_id uuid;
    v_report public.help2play_reports%ROWTYPE;
    v_updated public.help2play_reports%ROWTYPE;
    v_audit_action text;
    v_new_status text;
    v_note text;
BEGIN
    v_admin_id := auth.uid();

    IF v_admin_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    IF auth.jwt() ->> 'aal' IS DISTINCT FROM 'aal2' THEN
        RAISE EXCEPTION 'Administrator AAL2 verification required.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.help2play_admin_users
        WHERE user_id = v_admin_id
    ) THEN
        RAISE EXCEPTION 'Administrator access required.';
    END IF;

    IF p_action NOT IN ('review', 'resolve', 'dismiss') THEN
        RAISE EXCEPTION 'Invalid report action.';
    END IF;

    v_note := NULLIF(btrim(p_resolution_note), '');

    IF v_note IS NOT NULL AND char_length(v_note) > 1000 THEN
        RAISE EXCEPTION 'Resolution note exceeds 1000 characters.';
    END IF;

    IF p_action = 'review' AND v_note IS NOT NULL THEN
        RAISE EXCEPTION 'Resolution note is not accepted for review actions.';
    END IF;

    CASE p_action
        WHEN 'review' THEN
            v_new_status := 'reviewing';
            v_audit_action := 'report.review_started';

        WHEN 'resolve' THEN
            v_new_status := 'actioned';
            v_audit_action := 'report.resolved';

        WHEN 'dismiss' THEN
            v_new_status := 'dismissed';
            v_audit_action := 'report.dismissed';
    END CASE;

    SELECT *
    INTO v_report
    FROM public.help2play_reports
    WHERE id = p_report_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Report not found.';
    END IF;

    IF v_report.status NOT IN ('open', 'reviewing') THEN
        RAISE EXCEPTION 'Report cannot transition from its current status.';
    END IF;

    UPDATE public.help2play_reports
    SET
        status = v_new_status,
        reviewed_at = now(),
        reviewed_by = v_admin_id,
        resolution_note = CASE
            WHEN p_action IN ('resolve', 'dismiss') THEN v_note
            ELSE resolution_note
        END
    WHERE id = p_report_id
    RETURNING * INTO v_updated;

    INSERT INTO public.help2play_admin_audit_log (
        admin_user_id,
        action,
        target_type,
        target_id,
        details
    )
    VALUES (
        v_admin_id,
        v_audit_action,
        'report',
        p_report_id,
        jsonb_build_object(
            'previous_status', v_report.status,
            'new_status', v_new_status
        )
    );

    RETURN v_updated;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_update_help2play_report(uuid, text, text)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_update_help2play_report(uuid, text, text)
TO authenticated;