import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);

  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type");

  if (!tokenHash || type !== "email_change") {
    return NextResponse.redirect(
      `${origin}/email-change-confirmation?status=invalid`
    );
  }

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

  const { data, error } = await supabase.auth.verifyOtp({
    token_hash: tokenHash,
    type: "email_change",
  });

  let status: string;

  if (error) {
    status = "invalid";
    } else if (!data.user) {
    // Supabase accepted the first confirmation.
    status = "pending";
    } else {
    // Both confirmations have been completed.
    status = "success";
    }

  const response = NextResponse.redirect(
    `${origin}/email-change-confirmation?status=${status}`
  );

  cookiesToSet.forEach(({ name, value, options }) => {
    response.cookies.set(name, value, options);
  });

  return response;
}