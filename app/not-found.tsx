import Link from "next/link";
import SiteHeader from "@/components/SiteHeader";

export default function NotFound() {
  return (
    <>
      <SiteHeader />

      <main className="flex flex-1 items-center justify-center bg-slate-50 px-5 py-20">
        <div className="mx-auto w-full max-w-xl text-center">
          <p className="mb-4 text-7xl font-black tracking-tight text-[#f5c400] sm:text-8xl">
            404
          </p>

          <h1 className="mb-4 text-2xl font-black text-[#071a45] sm:text-3xl">
            Page not found
          </h1>

          <p className="mb-8 leading-relaxed text-slate-600">
            Looks like this page has gone missing. No worries — there are
            plenty of ways to get back into the game.
          </p>

          <Link
            href="/"
            className="inline-flex items-center justify-center rounded-full bg-[#f5c400] px-7 py-3 font-extrabold text-[#071a45] transition hover:bg-[#e8b900]"
          >
            Back to Home
          </Link>
        </div>
      </main>
    </>
  );
}