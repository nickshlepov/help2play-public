import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { safeNextDestination } from "@/lib/auth/safe-next";
import { getBootstrapAdminIdentity } from "@/lib/admin/identities";
import MfaChallengeClient from "./MfaChallengeClient";
import AdminSignOut from "@/components/admin/AdminSignOut";


type Props = {
  searchParams: Promise<{ next?: string; error?: string }>;
};

export const metadata: Metadata = {
  title: "Administrator verification | Help2Play",
  robots: { index: false, follow: false },
};

async function AdminMfaContent({ searchParams }: Props) {
  await connection();

  const params = await searchParams;
  const next = safeNextDestination(params.next);
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    redirect(`/login?next=${encodeURIComponent(next)}`);
  }

  // AAL1 is intentionally allowed on this page. Privileged APIs still
  // enforce AAL2 and the explicit administrator registry assignment.
  if (!getBootstrapAdminIdentity(user.id)) {
    redirect("/");
  }

  return (
    <>
      <AdminSignOut />
      <MfaChallengeClient
        next={next}
        serverSessionError={params.error === "session"}
      />
    </>
  );
}

export default function AdminMfaPage(props: Props) {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-[#f4f8fc] px-5 py-12 text-[#142642]">
          <section className="mx-auto max-w-xl rounded-2xl border border-[#d6e4fb] bg-white p-6 shadow-sm sm:p-8">
            <p className="text-sm font-semibold">Loading administrator verification…</p>
          </section>
        </main>
      }
    >
      <AdminMfaContent {...props} />
    </Suspense>
  );
}
