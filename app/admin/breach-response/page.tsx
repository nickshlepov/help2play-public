import fs from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { requireHelp2PlayAdmin } from "@/lib/admin/auth";
import AdminSignOut from "@/components/admin/AdminSignOut";

export const metadata: Metadata = {
  title: "Breach Response Procedure | Help2Play",
  robots: { index: false, follow: false },
};

// This authenticated admin page intentionally uses request-time data.
export const instant = false;

export default async function AdminBreachResponsePage() {
  await connection();
  const authorization = await requireHelp2PlayAdmin();
  if (!authorization.ok) {
    if (authorization.reason === "unauthenticated") redirect("/login?next=%2Fadmin%2Fbreach-response");
    if (authorization.reason === "mfa_required") redirect("/admin/mfa?next=%2Fadmin%2Fbreach-response");
    if (authorization.reason === "not_admin") notFound();
    return <main className="p-8">Administrator verification unavailable.</main>;
  }

  // Read on the server only after administrator authorisation. The file is
  // outside /public, so it is never served as a static asset.
  const markdown = fs.readFileSync(
    path.join(process.cwd(), "content", "admin", "breach-response-procedure.md"),
    "utf8"
  );

  return (
    <main className="min-h-screen bg-[#f4f8fc] px-5 py-12 text-[#142642]">
      <AdminSignOut />
      <section className="mx-auto max-w-3xl">
        <Link href="/admin" className="text-sm font-semibold text-[#2864c5] underline">
          ← Administration
        </Link>
        <article className="mt-6 rounded-2xl border border-[#d6e4fb] bg-white px-6 py-8 shadow-sm sm:px-10">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              h1: ({ children }) => <h1 className="mb-6 text-3xl font-extrabold">{children}</h1>,
              h2: ({ children }) => (
                <h2 className="mb-3 mt-9 border-b border-slate-100 pb-2 text-xl font-bold">{children}</h2>
              ),
              p: ({ children }) => <p className="mb-4 text-sm leading-7 text-slate-700">{children}</p>,
              ul: ({ children }) => <ul className="mb-5 ml-6 list-disc space-y-2 text-sm leading-7 text-slate-700">{children}</ul>,
              ol: ({ children }) => <ol className="mb-5 ml-6 list-decimal space-y-2 text-sm leading-7 text-slate-700">{children}</ol>,
              a: ({ href, children }) => (
                <a href={href} className="font-semibold text-[#2864c5] underline" target="_blank" rel="noreferrer">
                  {children}
                </a>
              ),
              table: ({ children }) => (
                <div className="mb-6 overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">{children}</table>
                </div>
              ),
              th: ({ children }) => <th className="border border-slate-200 bg-slate-100 px-3 py-2 font-bold">{children}</th>,
              td: ({ children }) => <td className="break-words border border-slate-200 px-3 py-2 text-slate-700">{children}</td>,
              hr: () => <hr className="my-8 border-slate-200" />,
            }}
          >
            {markdown}
          </ReactMarkdown>
        </article>
      </section>
    </main>
  );
}
