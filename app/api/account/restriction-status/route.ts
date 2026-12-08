import { createSupabaseServerClient } from "@/lib/supabase/server";
import { connection } from "next/server";

export async function GET() {
  await connection();

  try {
    const supabase = await createSupabaseServerClient();
    const { data: userData, error: userError } = await supabase.auth.getUser();

    if (userError || !userData.user) {
      return Response.json(
        { authenticated: false, restricted: false },
        { status: 401, headers: { "Cache-Control": "private, no-store, max-age=0" } }
      );
    }

    const { data, error } = await supabase.rpc("is_help2play_account_restricted");
    if (error) {
      console.error("Account restriction status check failed:", error);
      return Response.json(
        { error: "Account status could not be verified." },
        { status: 503, headers: { "Cache-Control": "private, no-store, max-age=0" } }
      );
    }

    return Response.json(
      { authenticated: true, restricted: data === true },
      { headers: { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" } }
    );
  } catch (error) {
    console.error("Account restriction status endpoint failed:", error);
    return Response.json(
      { error: "Account status could not be verified." },
      { status: 503, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }
}
