import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { safeNextDestination } from "@/lib/auth/safe-next";
import { getBootstrapAdminIdentity } from "@/lib/admin/identities";

const INVITATION_COOKIE = "help2play_invitation_code";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);

  // Preserve only a same-site destination; reject encoded separators and loops.
  const next = safeNextDestination(searchParams.get("next"));
  const cookieStore = await cookies();
  let cookiesToSet: {
    name: string;
    value: string;
    options: Record<string, unknown>;
  }[] = [];

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToUpdate) {
          cookiesToSet = cookiesToUpdate;
        },
      },
    }
  );

  // Email OTP verification establishes the browser session. Validate that
  // session server-side before continuing the existing post-login flow.
  const { data: authData, error: authError } = await supabase.auth.getUser();

  if (authError || !authData.user) {
    const errorCode = authError?.code === "user_banned" ? "user_banned" : "auth";
    return NextResponse.redirect(
      `${origin}/login?error_code=${encodeURIComponent(errorCode)}`
    );
  }

  // The administrator must complete TOTP step-up before continuing.
  // Ordinary users retain the existing profile/consent flow unchanged.
  if (getBootstrapAdminIdentity(authData.user.id)) {
    const response = NextResponse.redirect(
      `${origin}/admin/mfa?next=${encodeURIComponent(next)}`
    );

    cookiesToSet.forEach(({ name, value, options }) => {
      response.cookies.set(name, value, options);
    });

    response.cookies.set(INVITATION_COOKIE, "", {
      maxAge: 0,
      path: "/",
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });

    return response;
  }

  // Check whether the authenticated user has a valid profile.
  const { data: profile, error: profileError } = await supabase
    .from("parent_contacts")
    .select("first_name")
    .eq("user_id", authData.user.id)
    .maybeSingle();

  let destination: string;

  if (profileError || !profile || !profile.first_name?.trim()) {
    destination = `/profile?next=${encodeURIComponent(next)}`;

    if (profileError) {
      destination += "&error=profile_check";
    }
  } else {
    // Check whether current Privacy Policy and Terms consent exists.
    const { data: hasCurrentConsents, error: consentError } =
      await supabase.rpc("has_current_help2play_legal_consents");

    if (consentError || !hasCurrentConsents) {
      destination = `/profile?next=${encodeURIComponent(next)}`;

      if (consentError) {
        destination += "&error=consent_check";
      }
    } else {
      destination = next;
    }
  }

  // Create the final redirect and attach any refreshed authentication cookies.
  const response = NextResponse.redirect(`${origin}${destination}`);

  cookiesToSet.forEach(({ name, value, options }) => {
    response.cookies.set(name, value, options);
  });

  // Clear the temporary invitation after successful authentication.
  response.cookies.set(INVITATION_COOKIE, "", {
    maxAge: 0,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });

  return response;
}
