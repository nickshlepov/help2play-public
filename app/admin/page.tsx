import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { requireHelp2PlayAdmin } from "@/lib/admin/auth";
import AdminSignOut from "@/components/admin/AdminSignOut";

export const instant = false;

export const metadata: Metadata = {
  title: "Help2Play Administration",
  robots: { index: false, follow: false },
};

export default async function AdminHomePage() {
  await connection();

  const authorization = await requireHelp2PlayAdmin();
  if (!authorization.ok) {
    switch (authorization.reason) {
      case "unauthenticated":
        redirect("/login?next=%2Fadmin");
      case "mfa_required":
        redirect("/admin/mfa?next=%2Fadmin");
      case "not_admin":
        notFound();
      case "verification_failed":
        return (
          <main className="min-h-screen bg-[#f4f8fc] px-5 py-12 text-[#142642]">
            <section className="mx-auto max-w-xl rounded-2xl border border-[#d6e4fb] bg-white p-6 shadow-sm">
              <h1 className="text-xl font-bold">Administrator verification unavailable</h1>
              <p className="mt-3 text-sm text-slate-600">
                Administrator access could not be verified. Please try again later.
              </p>
            </section>
          </main>
        );
    }
  }

  return (
    <main className="min-h-screen bg-[#f4f8fc] px-5 py-12 text-[#142642]">
      <AdminSignOut />
      <section className="mx-auto max-w-2xl">
        <p className="text-sm font-bold uppercase tracking-wider text-[#2864c5]">
          Help2Play administration
        </p>
        <h1 className="mt-2 text-3xl font-extrabold">Admin</h1>
        <p className="mt-2 text-sm text-[#355174]">
          Choose an administration area.
        </p>

        <nav aria-label="Administration" className="mt-8 grid gap-4 sm:grid-cols-2">
          <Link
            href="/admin/reports"
            className="rounded-2xl border border-[#d6e4fb] bg-white p-6 shadow-sm transition hover:border-[#2864c5] hover:shadow-md"
          >
            <span className="block text-lg font-bold">Reports</span>
            <span className="mt-2 block text-sm text-[#526b8c]">
              Review and manage community reports.
            </span>
          </Link>
          <Link
            href="/admin/restrictions"
            className="rounded-2xl border border-[#d6e4fb] bg-white p-6 shadow-sm transition hover:border-[#2864c5] hover:shadow-md"
          >
            <span className="block text-lg font-bold">Account Restrictions</span>
            <span className="mt-2 block text-sm text-[#526b8c]">
              View moderation decisions and restriction history.
            </span>
          </Link>
          <Link
            href="/admin/breach-response"
            className="rounded-2xl border border-[#d6e4fb] bg-white p-6 shadow-sm transition hover:border-[#2864c5] hover:shadow-md"
          >
            <span className="block text-lg font-bold">Breach Response Procedure</span>
            <span className="mt-2 block text-sm text-[#526b8c]">
              What to do if personal information may have been exposed.
            </span>
          </Link>
        </nav>

        <Link href="/" className="mt-8 inline-block font-semibold text-[#2864c5] underline">
          ← Return to Help2Play
        </Link>
      </section>
    </main>
  );
}
