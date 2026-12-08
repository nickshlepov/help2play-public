-- Migration 75
-- Revoke access to legacy Request and Accept RPCs.
-- The new three-argument RPCs enforce legal acknowledgements.

REVOKE EXECUTE ON FUNCTION
    public.create_rate_limited_cleat_request(uuid, text)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE EXECUTE ON FUNCTION
    public.accept_cleat_request(uuid, text)
FROM PUBLIC, anon, authenticated, service_role;
