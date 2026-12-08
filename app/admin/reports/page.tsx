import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { requireHelp2PlayAdmin } from "@/lib/admin/auth";
import ReportsQueueClient from "./ReportsQueueClient";
import AdminSignOut from "@/components/admin/AdminSignOut";

export const metadata: Metadata = {
  title: "Report Management | Help2Play",
  robots: { index: false, follow: false },
};

async function AdminReportsContent() {
  await connection();

  const authorization = await requireHelp2PlayAdmin();

  if (!authorization.ok) {
    switch (authorization.reason) {
      case "unauthenticated":
        redirect("/login?next=%2Fadmin%2Freports");

      case "mfa_required":
        redirect("/admin/mfa?next=%2Fadmin%2Freports");

      case "not_admin":
        notFound();

      case "verification_failed":
        return (
          <main className="min-h-screen bg-[#f4f8fc] px-5 py-12 text-[#142642]">
            <section className="mx-auto max-w-xl rounded-2xl border border-[#d6e4fb] bg-white p-6 shadow-sm">
              <h1 className="text-xl font-bold">
                Administrator verification unavailable
              </h1>
              <p className="mt-3 text-sm text-slate-600">
                Administrator access could not be verified. Please try again
                later.
              </p>
            </section>
          </main>
        );
    }
  }

  return (
    <>
      <AdminSignOut />
      <ReportsQueueClient />
    </>
  );
}

export default function AdminReportsPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-[#f4f8fc] px-5 py-12 text-[#142642]">
          <section className="mx-auto max-w-xl rounded-2xl border border-[#d6e4fb] bg-white p-6 shadow-sm">
            <p className="text-sm font-semibold">
              Loading administrator reports…
            </p>
          </section>
        </main>
      }
    >
      <AdminReportsContent />
    </Suspense>
  );
}