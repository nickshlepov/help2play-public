import Link from "next/link";

export default function SiteFooter() {
  return (
    <footer className="bg-white px-5 py-8 text-center sm:px-8">
      <p className="text-2xl font-black tracking-tight text-[#071a45]">
        help<span className="text-[#f5c400]">2</span>play
      </p>

      <p className="mt-2 text-xs font-bold uppercase tracking-widest text-slate-500">
        Community Equipment Exchange
      </p>

      <p className="mt-4 text-sm text-slate-500">
        Built for the community. Keeping young players in the game.
      </p>

      <p className="mt-2 text-xs text-slate-400">
        A community exchange for local soccer families.
      </p>

      <nav
        aria-label="Footer navigation"
        className="mt-5 flex flex-wrap justify-center gap-x-6 gap-y-2 text-xs font-semibold text-slate-500"
      >
        <Link href="/about" className="hover:text-[#071a45] hover:underline">
          About
        </Link>
        <Link href="/privacy-policy" className="hover:text-[#071a45] hover:underline">
          Privacy Policy
        </Link>
        <Link href="/terms-of-use" className="hover:text-[#071a45] hover:underline">
          Terms of Use
        </Link>
        <Link href="/safety-notice" className="hover:text-[#071a45] hover:underline">
          Safety Notice
        </Link>
      </nav>

      <p className="mt-5 text-xs text-slate-400">© 2026 Help2Play</p>
    </footer>
  );
}
