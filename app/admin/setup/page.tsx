import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import MfaSetupClient from "./MfaSetupClient";
import AdminSignOut from "@/components/admin/AdminSignOut";

export const metadata: Metadata = {
  title: "Administrator MFA Setup | Help2Play",
  robots: { index: false, follow: false },
};

async function AdminMfaSetupContent() {
  await connection();

  // Authenticate the current browser session. AAL1 is intentionally allowed:
  // this page is the controlled re-enrolment path after an administrator's
  // previous TOTP factor has been removed.
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    redirect("/login?next=%2Fadmin%2Fsetup");
  }

  // Use the server-only service-role client for the registry lookup. Do not use
  // requireHelp2PlayAdmin(): it requires AAL2 and would lock out recovery at AAL1.
  const adminClient = createSupabaseAdminClient();

  const { data: assignment, error: assignmentError } = await adminClient
    .from("help2play_admin_users")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();

  // Fail closed if the registry cannot be checked.
  if (assignmentError) {
    console.error("Administrator setup registry lookup failed:", assignmentError);
    notFound();
  }

  if (!assignment) {
    notFound();
  }

  // Check factors through the Auth Admin API, independently of the user's AAL1
  // session. This prevents an administrator with an existing verified TOTP
  // factor from using the setup page to enrol an additional factor.
  const { data: factorData, error: factorError } =
    await adminClient.auth.admin.mfa.listFactors({ userId: user.id });

  // Fail closed if factor status cannot be established.
  if (factorError || !factorData) {
    console.error("Administrator setup factor lookup failed:", factorError);
    notFound();
  }

  const verifiedTotp = factorData.factors.some(
    (factor) => factor.factor_type === "totp" && factor.status === "verified",
  );

  if (verifiedTotp) {
    notFound();
  }

  // This label is display-only. Authorization comes exclusively from the
  // administrator registry lookup above.
  const accountLabel = user.email ?? "registered administrator";

  return (
    <>
      <AdminSignOut />
      <MfaSetupClient accountLabel={accountLabel} />
    </>
  );
}

export default function AdminMfaSetupPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-[#f4f8fc] px-5 py-12 text-[#142642]">
          <section className="mx-auto max-w-xl rounded-2xl border border-[#d6e4fb] bg-white p-6 shadow-sm sm:p-8">
            <p className="text-sm font-semibold">Loading administrator setup…</p>
          </section>
        </main>
      }
    >
      <AdminMfaSetupContent />
    </Suspense>
  );
}
