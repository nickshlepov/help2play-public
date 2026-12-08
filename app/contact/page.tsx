import Link from "next/link";
import SiteHeader from "@/components/SiteHeader";

const contactOptions = [
  {
    title: "General Enquiries",
    description:
      "Questions about Help2Play, how the platform works or general information.",
    email: "contact@help2play.ca",
  },
  {
    title: "Support",
    description:
      "Need assistance with your account, a listing or an equipment exchange?",
    email: "support@help2play.ca",
  },
  {
    title: "Partnerships & Collaborations",
    description:
      "Interested in supporting Help2Play or exploring a collaboration?",
    email: "collab@help2play.ca",
  },
];

export default function ContactPage() {
  return (
    <>
      <SiteHeader />

      <main className="min-h-screen bg-[#f4f8fc] px-5 py-14 text-[#142642] sm:px-8">
        <div className="mx-auto max-w-4xl">
          <div className="text-center">
            <p className="text-sm font-extrabold uppercase tracking-wider text-[#2864c5]">
              We&apos;re here to help
            </p>

            <h1 className="mt-3 text-4xl font-extrabold tracking-tight text-[#071a45]">
              Contact Help2Play
            </h1>

            <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-[#355174]">
              Whether you have a question, need assistance or would like to
              explore working together, we&apos;d be happy to hear from you.
            </p>
          </div>

          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {contactOptions.map((option) => (
              <section
                key={option.title}
                className="flex flex-col rounded-2xl border border-[#d6e4fb] bg-white p-6"
              >
                <h2 className="text-xl font-extrabold text-[#071a45]">
                  {option.title}
                </h2>

                <p className="mt-3 flex-1 text-sm leading-relaxed text-[#355174]">
                  {option.description}
                </p>

                <a
                  href={`mailto:${option.email}`}
                  className="mt-6 break-words text-sm font-bold text-[#2864c5] hover:underline"
                >
                  {option.email}
                </a>
              </section>
            ))}
          </div>

          <div className="mt-12 text-center">
            <p className="text-sm text-[#355174]">
              Thank you for being part of the Help2Play community.
            </p>

            <Link
              href="/"
              className="mt-5 inline-flex rounded-full bg-[#f5c400] px-7 py-3 text-sm font-extrabold text-[#071a45] transition hover:bg-[#e8b900]"
            >
              Back to Home
            </Link>
          </div>
        </div>
      </main>
    </>
  );
}