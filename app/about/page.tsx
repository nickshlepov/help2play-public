import fs from "node:fs";
import path from "node:path";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";

export const metadata = {
  title: "About | Help2Play",
  description: "Learn about Help2Play and our community.",
};

export default function AboutPage() {
  const filePath = path.join(process.cwd(), "content", "about.md");
  const markdown = fs.readFileSync(filePath, "utf8");

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <SiteHeader />
      <main className="w-full flex-1 px-5 py-10 sm:px-8">
        <article className="mx-auto max-w-3xl rounded-2xl bg-white px-6 py-8 shadow-sm sm:px-10 sm:py-10">
          <div className="max-w-none text-slate-700">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                h1: ({ children }) => (
                  <h1 className="mb-2 text-3xl font-black tracking-tight text-[#071a45]">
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
                hr: () => <hr className="my-8 border-slate-200" />,
              }}
            >
              {markdown}
            </ReactMarkdown>
          </div>
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}