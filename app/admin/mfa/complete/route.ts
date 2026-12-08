import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getBootstrapAdminIdentity } from "@/lib/admin/identities";


/**
 * Complete administrator login only after the browser's TOTP step-up has
 * propagated to the server-side session. Administrators then land on the
 * protected administration home page.
 */
export async function GET(request: Request) {
  const { origin } = new URL(request.url);
  const supabase = await createSupabaseServerClient();

  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) {
    return NextResponse.redirect(
      `${origin}/login?next=%2Fadmin`
    );
  }

  if (!getBootstrapAdminIdentity(user.id)) {
    return NextResponse.redirect(`${origin}/`);
  }

  const { data: assurance, error: assuranceError } =
    await supabase.auth.mfa.getAuthenticatorAssuranceLevel();

  if (assuranceError || assurance.currentLevel !== "aal2") {
    // An explicit error prevents the client from automatically redirecting
    // back here if browser/server session assurance is inconsistent.
    return NextResponse.redirect(
      `${origin}/admin/mfa?error=session&next=%2Fadmin`
    );
  }

  // Successful administrator MFA always lands on the admin home page.
  const destination = "/admin";

  return NextResponse.redirect(`${origin}${destination}`);
}
