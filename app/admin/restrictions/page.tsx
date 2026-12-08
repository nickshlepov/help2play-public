import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { requireHelp2PlayAdmin } from "@/lib/admin/auth";
import RestrictionsClient from "./RestrictionsClient";
import AdminSignOut from "@/components/admin/AdminSignOut";

export const metadata: Metadata = { title: "Account Restrictions | Help2Play", robots: { index: false, follow: false } };

// This authenticated admin page intentionally uses request-time data.
export const instant = false;

export default async function AdminRestrictionsPage() {
  await connection();
  const authorization = await requireHelp2PlayAdmin();
  if (!authorization.ok) {
    if (authorization.reason === "unauthenticated") redirect("/login?next=%2Fadmin%2Frestrictions");
    if (authorization.reason === "mfa_required") redirect("/admin/mfa?next=%2Fadmin%2Frestrictions");
    if (authorization.reason === "not_admin") notFound();
    return <main className="p-8">Administrator verification unavailable.</main>;
  }
  return (
    <>
      <AdminSignOut />
      <RestrictionsClient />
    </>
  );
}
