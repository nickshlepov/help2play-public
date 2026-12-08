import "server-only";

import { createClient } from "@supabase/supabase-js";

/**
 * Creates a server-only Supabase client with the service-role secret.
 * Never import this module from a Client Component or expose this client
 * through an API response.
 */
export function createSupabaseAdminClient() {
  const supabaseUrl = process.env.SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;

  if (!supabaseUrl || !secretKey) {
    throw new Error("Supabase server credentials are not configured.");
  }

  return createClient(supabaseUrl, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
