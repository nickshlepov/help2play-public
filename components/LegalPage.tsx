import fs from "node:fs";
import path from "node:path";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

type LegalPageProps = {
  fileName: string;
};

export default function LegalPage({ fileName }: LegalPageProps) {
  const filePath = path.join(
    process.cwd(),
    "content",
    "legal",
    fileName
  );

  const markdown = fs.readFileSync(filePath, "utf8");

  return (
    <main className="min-h-screen bg-slate-50 px-5 py-10 sm:px-8">
      <div className="mx-auto max-w-3xl">
        <header className="mb-8">
          <Link
            href="/"
            className="text-sm font-bold text-[#071a45] hover:underline"
          >
            ← Back to Help2Play
          </Link>

          <div className="mt-6 flex flex-wrap gap-4 border-b border-slate-200 pb-4 text-sm">
            <Link
              href="/privacy-policy"
              className="font-semibold text-slate-600 hover:text-[#071a45]"
            >
              Privacy Policy
            </Link>
            <Link
              href="/terms-of-use"
              className="font-semibold text-slate-600 hover:text-[#071a45]"
            >
              Terms of Use
            </Link>
            <Link
              href="/safety-notice"
              className="font-semibold text-slate-600 hover:text-[#071a45]"
            >
              Safety Notice
            </Link>
          </div>
        </header>

        <article className="rounded-2xl bg-white px-6 py-8 shadow-sm sm:px-10 sm:py-10">
          <div className="max-w-none text-slate-700">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                h1: ({ children }) => (
                  <h1 className="mb-6 text-3xl font-black tracking-tight text-[#071a45]">
                    {children}
                  </h1>
                ),
                h2: ({ children }) => (
                  <h2 className="mb-3 mt-9 border-b border-slate-100 pb-2 text-xl font-bold text-[#071a45]">
                    {children}
                  </h2>
                ),
                h3: ({ children }) => (
                  <h3 className="mb-2 mt-6 text-lg font-bold text-[#071a45]">
                    {children}
                  </h3>
                ),
                p: ({ children }) => (
                  <p className="mb-4 text-sm leading-7 text-slate-600">
                    {children}
                  </p>
                ),
                ul: ({ children }) => (
                  <ul className="mb-5 ml-6 list-disc space-y-2 text-sm leading-7 text-slate-600">
                    {children}
                  </ul>
                ),
                ol: ({ children }) => (
                  <ol className="mb-5 ml-6 list-decimal space-y-2 text-sm leading-7 text-slate-600">
                    {children}
                  </ol>
                ),
                li: ({ children }) => <li className="pl-1">{children}</li>,
                strong: ({ children }) => (
                  <strong className="font-bold text-slate-800">
                    {children}
                  </strong>
                ),
                a: ({ href, children }) => (
                  <a
                    href={href}
                    className="font-semibold text-blue-700 underline hover:text-blue-900"
                    target={href?.startsWith("http") ? "_blank" : undefined}
                    rel={href?.startsWith("http") ? "noreferrer" : undefined}
                  >
                    {children}
                  </a>
                ),
                table: ({ children }) => (
                  <div className="mb-6 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-sm">
                      {children}
                    </table>
                  </div>
                ),
                th: ({ children }) => (
                  <th className="border border-slate-200 bg-slate-100 px-3 py-2 font-bold text-[#071a45]">
                    {children}
                  </th>
                ),
                td: ({ children }) => (
                  <td className="border border-slate-200 px-3 py-2 text-slate-600">
                    {children}
                  </td>
                ),
                hr: () => <hr className="my-8 border-slate-200" />,
              }}
            >
              {markdown}
            </ReactMarkdown>
          </div>
        </article>

        <footer className="py-8 text-center text-xs text-slate-400">
          © 2026 Help2Play
        </footer>
      </div>
    </main>
  );
}