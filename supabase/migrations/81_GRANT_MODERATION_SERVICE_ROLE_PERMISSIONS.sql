-- Help2Play Reporting Flow Corrections — Update 2
-- Allow the admin service role to read reported messages and update
-- listing moderation visibility without granting broader table access.

GRANT SELECT ON TABLE public.cleat_messages TO service_role;

GRANT UPDATE (moderation_hidden_at)
ON TABLE public.cleat_listings TO service_role;
