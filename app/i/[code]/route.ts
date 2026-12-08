import { NextResponse } from "next/server";

const INVITATION_COOKIE = "help2play_invitation_code";
const VISITOR_COOKIE = "help2play_visitor";

const COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

function isValidUuid(value: string | undefined): value is string {
  return !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ code: string }> }
) {
  const { code: rawCode } = await params;
  const code = rawCode.trim().toUpperCase();

  let response = NextResponse.redirect(new URL("/", request.url));

  if (!/^A[0-9]{5,}$/.test(code)) {
    return response;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    console.error("Supabase environment variables are missing.");
    return response;
  }

  const existingVisitorToken = request.headers
    .get("cookie")
    ?.split(";")
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(`${VISITOR_COOKIE}=`))
    ?.split("=")
    .slice(1)
    .join("=");

  const visitorToken = isValidUuid(existingVisitorToken)
    ? existingVisitorToken
    : crypto.randomUUID();

  try {
    const visitResponse = await fetch(
      `${supabaseUrl}/rest/v1/rpc/record_help2play_invitation_visit`,
      {
        method: "POST",
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          p_code: code,
          p_visitor_token: visitorToken,
        }),
        cache: "no-store",
      }
    );

    if (!visitResponse.ok) {
      console.error(
        "Could not record invitation visit:",
        await visitResponse.text()
      );
      return response;
    }

    const isValidInvitation = await visitResponse.json();

    if (isValidInvitation !== true) {
      return response;
    }

    response = NextResponse.redirect(new URL("/?invite=1", request.url));

    response.cookies.set(INVITATION_COOKIE, code, {
      maxAge: COOKIE_MAX_AGE,
      path: "/",
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      httpOnly: false,
    });

    response.cookies.set(VISITOR_COOKIE, visitorToken, {
      maxAge: COOKIE_MAX_AGE,
      path: "/",
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      httpOnly: true,
    });
  } catch (error) {
    console.error("Invitation processing failed:", error);
  }

  return response;
}