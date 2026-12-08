"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";

// One container for every section so edges line up down the page.
const container = "mx-auto w-full max-w-[1400px] px-4 sm:px-6 lg:px-8";

const steps = [
  {
    number: "01",
    title: "Offer",
    description:
      "Have cleats your child has outgrown? Pass them on to another player.",
  },
  {
    number: "02",
    title: "Find",
    description: "Browse available cleats and request a pair that fits.",
  },
  {
    number: "03",
    title: "Connect",
    description:
      "Parents arrange the handover, ideally at the club or a training session.",
  },
];

const casaValues = [
  {
    title: "Community",
    description: "Stronger communities start with helping one another.",
    icon: "community",
  },
  {
    title: "Accessibility",
    description: "Making sports equipment easier to access.",
    icon: "accessibility",
  },
  {
    title: "Sustainability",
    description: "Giving good equipment another life.",
    icon: "sustainability",
  },
  {
    title: "Affordability",
    description: "Keeping participation affordable for families.",
    icon: "affordability",
  },
];

function CasaIcon({ name }: { name: string }) {
  return (
    <svg
      viewBox="0 0 48 48"
      className="h-10 w-10 text-[#f5c400]"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {name === "community" && (
        <>
          <circle cx="24" cy="15" r="6" />
          <circle cx="11" cy="20" r="4" />
          <circle cx="37" cy="20" r="4" />
          <path d="M13 39v-4a11 11 0 0 1 22 0v4H13Z" />
          <path d="M4 37v-3a7 7 0 0 1 8-7" />
          <path d="M44 37v-3a7 7 0 0 0-8-7" />
        </>
      )}

      {/* Open door: easy to get in. */}
      {name === "accessibility" && (
        <>
          <path d="M6 42h36" />
          <path d="M13 42V6h22v36" />
          <path d="M13 6 27 10v34l-14-2Z" />
          <circle cx="23" cy="26" r="1.25" fill="currentColor" />
        </>
      )}

      {name === "sustainability" && (
        <>
          <path d="M39 7C20 7 9 15 9 28c0 7 5 12 12 12 13 0 18-12 18-33Z" />
          <path d="M8 42c5-12 13-20 24-27" />
        </>
      )}

      {name === "affordability" && (
        <path d="M24 42 7 25C-2 15 12 2 24 14 36 2 50 15 41 25L24 42Z" />
      )}
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinecap="round"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinecap="round"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

/* ---------- Listings (filters, cards, loading/error/empty states) ---------- */
type Condition = "New" | "Like new" | "Used — good condition";

type Cleat = {
  id: string;
  brand: string;
  size: string;
  condition: Condition;
  photoUrl: string | null;
};

type Status = "loading" | "ready" | "error";

const conditions: Condition[] = ["New", "Like new", "Used — good condition"];

const conditionStyles: Record<Condition, string> = {
  New: "bg-emerald-50 text-emerald-800",
  "Like new": "bg-blue-50 text-blue-800",
  "Used — good condition": "bg-slate-100 text-slate-700",
};

// Presentation only: tints for cards without a photo.
const placeholderTones = [
  { background: "#f1f5f9", accent: "#1e3a8a" },
  { background: "#eff6ff", accent: "#1d4ed8" },
  { background: "#f8fafc", accent: "#334155" },
];

const PAGE_SIZE = 8;
const SIGNED_URL_TTL_SECONDS = 60 * 60;

// Random order, fixed for the whole visit (browser tab), so the list
// doesn't jump while a parent scrolls, opens a pair and comes back.
const SHUFFLE_SEED_KEY = "h2p-listing-order-seed";

function getVisitSeed(): string {
  try {
    const saved = window.sessionStorage.getItem(SHUFFLE_SEED_KEY);
    if (saved) return saved;
    const seed = Math.random().toString(36).slice(2);
    window.sessionStorage.setItem(SHUFFLE_SEED_KEY, seed);
    return seed;
  } catch {
    // Storage blocked: still shuffle, just not kept between pages.
    return Math.random().toString(36).slice(2);
  }
}

// Small stable hash (FNV-1a). Same seed + id always gives the same rank,
// so new listings slot in without reshuffling the ones already shown.
function rankFor(seed: string, id: string): number {
  let hash = 2166136261;
  const text = `${seed}:${id}`;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function CleatListings() {
  const [size, setSize] = useState("All sizes");
  const [condition, setCondition] = useState("All conditions");
  const [cleats, setCleats] = useState<Cleat[]>([]);
  const [status, setStatus] = useState<Status>("loading");
  const [showAll, setShowAll] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function loadCleats() {
      const { data, error } = await supabase
        .from("cleat_listings")
        .select(`
          id,
          brand,
          size,
          condition,
          listing_photos (
            storage_path
          )
        `)
        .eq("status", "available")
        .order("created_at", { ascending: false })
        // Oldest photo first, so the same photo is always the cover.
        .order("created_at", {
          referencedTable: "listing_photos",
          ascending: true,
        });

      if (cancelled) return;

      if (error) {
        console.error("Could not load cleats:", error.message);
        setStatus("error");
        return;
      }

      const seed = getVisitSeed();
      const rows = [...(data ?? [])].sort(
        (a, b) => rankFor(seed, a.id) - rankFor(seed, b.id)
      );

      const coverPaths = rows
        .map((item) => item.listing_photos?.[0]?.storage_path)
        .filter((path): path is string => Boolean(path));

      // One request for all photo URLs instead of one per listing.
      const urlByPath = new Map<string, string>();

      if (coverPaths.length > 0) {
        const { data: signed, error: signError } = await supabase.storage
          .from("cleat-photos")
          .createSignedUrls(coverPaths, SIGNED_URL_TTL_SECONDS);

        if (signError) {
          console.error("Could not load photos:", signError.message);
        }

        signed?.forEach((entry) => {
          if (entry.path && entry.signedUrl && !entry.error) {
            urlByPath.set(entry.path, entry.signedUrl);
          }
        });
      }

      if (cancelled) return;

      setCleats(
        rows.map((item) => {
          const path = item.listing_photos?.[0]?.storage_path ?? null;

          return {
            id: item.id,
            brand: item.brand ?? "",
            size: item.size,
            condition: item.condition as Condition,
            photoUrl: path ? urlByPath.get(path) ?? null : null,
          };
        })
      );
      setStatus("ready");
    }

    void loadCleats();

    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const filteredCleats = useMemo(() => {
    return cleats.filter(
      (cleat) =>
        (size === "All sizes" || cleat.size === size) &&
        (condition === "All conditions" || cleat.condition === condition)
    );
  }, [cleats, size, condition]);

  const visibleCleats = showAll
    ? filteredCleats
    : filteredCleats.slice(0, PAGE_SIZE);

  function clearFilters() {
    setSize("All sizes");
    setCondition("All conditions");
    setShowAll(false);
  }

  function retry() {
    setStatus("loading");
    setReloadKey((key) => key + 1);
  }

  return (
    <>
      {/* Filters */}
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <label className="sr-only" htmlFor="size-filter">
          Shoe size
        </label>

        <select
          id="size-filter"
          value={size}
          onChange={(event) => {
            setSize(event.target.value);
            setShowAll(false);
          }}
          className="rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-[#071a45]"
        >
          <option value="All sizes">All sizes (US)</option>

          <optgroup label="Youth">
            {Array.from({ length: 26 }, (_, i) => `${1 + i * 0.5}Y`).map(
              (item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              )
            )}
          </optgroup>

          <optgroup label="Men's">
            {Array.from({ length: 22 }, (_, i) => `${3.5 + i * 0.5}M`).map(
              (item) => (
                <option key={`men-${item}`} value={item}>
                  {item}
                </option>
              )
            )}
          </optgroup>

          <optgroup label="Women's">
            {Array.from({ length: 22 }, (_, i) => `${3.5 + i * 0.5}W`).map(
              (item) => (
                <option key={`women-${item}`} value={item}>
                  {item}
                </option>
              )
            )}
          </optgroup>
        </select>

        <label className="sr-only" htmlFor="condition-filter">
          Filter by condition
        </label>

        <select
          id="condition-filter"
          value={condition}
          onChange={(event) => {
            setCondition(event.target.value);
            setShowAll(false);
          }}
          className="rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-[#071a45]"
        >
          <option value="All conditions">All conditions</option>

          {conditions.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>

        {(size !== "All sizes" || condition !== "All conditions") && (
          <button
            type="button"
            onClick={clearFilters}
            className="rounded-full bg-orange-100 px-5 py-3 text-sm font-semibold text-blue-700 transition hover:bg-orange-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          >
            Clear filters
          </button>
        )}
      </div>

      <p className="mt-5 text-center text-sm text-slate-500" aria-live="polite">
        {status === "loading" && "Loading listings…"}
        {status === "ready" &&
          `${filteredCleats.length} ${
            filteredCleats.length === 1 ? "pair" : "pairs"
          } available`}
      </p>

      {/* Listing cards */}
      {status !== "error" && (
        <div
          className="mt-6 grid gap-5 sm:grid-cols-2 xl:grid-cols-4"
          aria-busy={status === "loading"}
        >
          {status === "loading"
            ? Array.from({ length: PAGE_SIZE }, (_, i) => (
                <ListingSkeleton key={i} />
              ))
            : visibleCleats.map((cleat, index) => {
                const tone = placeholderTones[index % placeholderTones.length];

                return (
                  <article
                    key={cleat.id}
                    className="group overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm transition hover:-translate-y-1 hover:shadow-xl focus-within:ring-2 focus-within:ring-[#f5c400]"
                  >
                    <Link
                      href={`/listings/${cleat.id}`}
                      className="block focus:outline-none"
                    >
                      {/* 3:2 photo frame */}
                      <div
                        className="flex aspect-[3/2] items-center justify-center overflow-hidden"
                        style={{ backgroundColor: tone.background }}
                      >
                        {cleat.photoUrl ? (
                          <img
                            src={cleat.photoUrl}
                            alt={`${cleat.brand || "Soccer"} cleats, size ${cleat.size}`}
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-cover object-center"
                          />
                        ) : (
                          <div className="text-center">
                            <span className="block text-6xl" aria-hidden="true">
                              👟
                            </span>
                            <span
                              className="mt-2 block text-xs font-bold"
                              style={{ color: tone.accent }}
                            >
                              CLEATS EXCHANGE
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-extrabold text-[#071a45]">
                              {cleat.brand || "Soccer cleats"}
                            </h3>
                            <p className="mt-1 text-sm text-slate-500">
                              Size {cleat.size}
                            </p>
                          </div>

                          <span className="text-xs font-black text-blue-700">
                            ALWAYS FREE
                          </span>
                        </div>

                        <span
                          className={`mt-3 inline-flex rounded-full px-3 py-1 text-xs font-bold ${conditionStyles[cleat.condition]}`}
                        >
                          {cleat.condition}
                        </span>

                        {/* Visual affordance only: the whole card is the link. */}
                        <span
                          aria-hidden="true"
                          className="mt-4 block w-full rounded-full border border-slate-200 px-4 py-2.5 text-center text-sm font-bold text-[#071a45] transition group-hover:border-[#f5c400] group-hover:bg-yellow-50"
                        >
                          View details
                        </span>
                      </div>
                    </Link>
                  </article>
                );
              })}
        </div>
      )}

      {/* Error state */}
      {status === "error" && (
        <div className="mt-8 rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-10 text-center">
          <p className="font-bold text-[#071a45]">
            We couldn’t load the listings
          </p>
          <p className="mt-2 text-sm text-slate-500">
            Please check your connection and try again.
          </p>
          <button
            type="button"
            onClick={retry}
            className="mt-4 rounded-full bg-[#071a45] px-6 py-2.5 text-sm font-bold text-white transition hover:bg-[#18366d]"
          >
            Try again
          </button>
        </div>
      )}

      {/* Empty state */}
      {status === "ready" && filteredCleats.length === 0 && (
        <div className="mt-8 rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-10 text-center">
          <p className="font-bold text-[#071a45]">
            {cleats.length === 0
              ? "No cleats available just yet"
              : "No matching cleats"}
          </p>

          <p className="mt-2 text-sm text-slate-500">
            {cleats.length === 0
              ? "Check back soon, or offer a pair to the community."
              : "Try changing your size or condition filters."}
          </p>

        </div>
      )}

      {/* More listings */}
      {status === "ready" && filteredCleats.length > PAGE_SIZE && (
        <div className="mt-9 text-center">
          <button
            type="button"
            onClick={() => setShowAll(!showAll)}
            className="w-full max-w-sm rounded-full bg-[#071a45] px-8 py-3.5 font-bold text-white transition hover:bg-[#18366d]"
          >
            {showAll ? "Show fewer listings ↑" : "More listings →"}
          </button>
        </div>
      )}
    </>
  );
}

function ListingSkeleton() {
  return (
    <div
      className="animate-pulse overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm"
      aria-hidden="true"
    >
      <div className="aspect-[3/2] bg-slate-100" />
      <div className="space-y-3 p-4">
        <div className="h-4 w-1/2 rounded bg-slate-100" />
        <div className="h-3 w-1/4 rounded bg-slate-100" />
        <div className="h-5 w-2/5 rounded-full bg-slate-100" />
        <div className="h-10 w-full rounded-full bg-slate-100" />
      </div>
    </div>
  );
}

function PilotStamp() {
  return (
    <div
      className="relative inline-flex max-w-[220px] -rotate-6 flex-col items-center justify-center border-2 border-[#9f2525] px-3 py-1.5 text-center font-mono text-[11px] font-black uppercase leading-tight tracking-[0.12em] text-[#9f2525] opacity-90 shadow-[0_0_0_1px_rgba(159,37,37,0.18)] sm:text-xs"
      aria-label="Pilot 1. For Oak Ridges SC families."
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-[3px] border border-dashed border-[#9f2525]/75"
      />
      <span className="relative z-10 text-[1.15em] tracking-[0.18em]">Pilot 1</span>
      <span className="relative z-10 mt-0.5">For Oak Ridges SC families</span>
    </div>
  );
}

/* ---------- Page ---------- */

export default function Home() {
  return (
    <div className="min-h-screen bg-white text-[#071a45]">
      <SiteHeader />

      <main>
        {/* HERO */}
        <section className={`${container} pt-4 lg:pt-6`}>
          {/* The yellow sits behind the clipped hero and shows as a crescent
              under the curve, never over the photograph. */}
          <div className="relative overflow-hidden rounded-[28px] bg-[#f5c400] pb-[6px]">
            <svg className="absolute h-0 w-0" aria-hidden="true" focusable="false">
              <defs>
                <clipPath id="hero-bottom-curve" clipPathUnits="objectBoundingBox">
                  <path d="M0 0 H1 V0.96 C0.78 1 0.22 1 0 0.96 Z" />
                </clipPath>
              </defs>
            </svg>

            <div
              className="relative grid overflow-hidden bg-[#071a45] lg:grid-cols-[1.25fr_0.75fr]"
              style={{ clipPath: "url(#hero-bottom-curve)" }}
            >
              {/* Community photograph */}
              <div className="relative min-h-[240px] sm:min-h-[340px] lg:min-h-[520px]">
                <Image
                  src="/images/help2play-community-handover.png"
                  alt="A young player passing soccer cleats to another player"
                  fill
                  priority
                  sizes="(min-width: 1400px) 875px, (min-width: 1024px) 62.5vw, 100vw"
                  className="object-cover object-[58%_center]"
                />
                <div className="absolute inset-y-0 right-0 hidden w-[22%] bg-gradient-to-r from-transparent via-[#071a45]/50 to-[#071a45] lg:block" />
                <div className="absolute inset-0 bg-gradient-to-t from-[#071a45]/60 via-transparent to-transparent lg:hidden" />
              </div>

              {/* Hero message */}
              <div className="relative z-10 flex flex-col items-center justify-center px-6 pb-12 pt-8 text-center text-white sm:px-10 sm:pb-14 sm:pt-10 lg:px-10 lg:pb-20 lg:pt-10">
                <h1 className="text-[clamp(2.5rem,4.1vw,3.65rem)] font-black italic leading-[0.98] tracking-[-0.045em]">
                  Players{" "}
                  <span className="relative inline-block text-[#f5c400]">
                    help
                    {/* Marker swoosh: heavy on the left, tapering to a point
                        as it rises to the right. Filled shape, not a stroke. */}
                    <svg
                      className="absolute -bottom-[14px] -left-[4%] h-[20px] w-[130%] rotate-[2deg] overflow-visible"
                      viewBox="0 0 200 24"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M7 11 C55 8 125 6 198 3 C135 10 70 15 11 20 C3 21 1 12 7 11 Z"
                        fill="#f5c400"
                      />
                    </svg>
                  </span>
                  <br />
                  Players
                </h1>

                <p className="mt-6 max-w-md text-base leading-relaxed text-blue-100 sm:text-lg">
                  Kids outgrow their equipment fast. Pass it on and help more
                  young players stay in the game.
                </p>

                <div className="mt-8 flex w-full max-w-md flex-col gap-3 sm:flex-row lg:max-w-[280px] lg:flex-col">
                  <a
                    href="#browse"
                    className="flex flex-1 items-center justify-center gap-2 rounded-full bg-[#f5c400] px-6 py-4 font-extrabold text-[#071a45] transition hover:bg-yellow-300"
                  >
                    <SearchIcon />
                    Find cleats
                  </a>
                  <Link
                    href="/offer"
                    className="flex flex-1 items-center justify-center gap-2 rounded-full border-2 border-white/80 px-6 py-4 font-extrabold text-white transition hover:bg-white hover:text-[#071a45]"
                  >
                    Offer cleats
                  </Link>
                </div>

                <p className="mt-7 max-w-[19rem] text-base font-semibold tracking-[0.01em] text-white sm:text-lg">
                  Local families. Reused equipment.
                  <br className="hidden lg:block" /> More play.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* LISTINGS */}
        <section
          id="browse"
          className={`${container} scroll-mt-8 pt-14 pb-8 lg:pt-16 lg:pb-10`}
        >
          <div className="text-center">
            <div className="flex items-center justify-center gap-4">
              <span className="h-[3px] w-10 rounded-full bg-[#f5c400]" />
              <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-[#071a45] sm:text-sm">
                The Community Equipment Exchange
              </p>
              <span className="h-[3px] w-10 rounded-full bg-[#f5c400]" />
            </div>

            <div className="mt-3 flex flex-col items-center justify-center gap-3 md:flex-row md:gap-5">
              <h2 className="text-3xl font-black tracking-tight sm:text-5xl">
                Find your next pair.
              </h2>
              <PilotStamp />
            </div>

            <p className="mt-3 text-slate-500">
              Good equipment deserves another game.
            </p>
          </div>

          <CleatListings />
        </section>

        {/* HOW IT WORKS + CASA PHILOSOPHY */}
        <section className={`${container} pb-12`}>
          <div className="grid items-stretch gap-4 lg:grid-cols-2">
            {/* HOW IT WORKS */}
            <div
              id="how-it-works"
              className="flex h-full scroll-mt-8 flex-col rounded-3xl bg-[#eaf3ff] p-6 sm:p-8"
            >
              <p className="min-h-5 text-xs font-extrabold uppercase tracking-wider text-blue-700 sm:text-sm">
                Simple. Local. Community-driven.
              </p>

              <h2 className="mt-1 min-h-[42px] text-3xl font-black tracking-tight text-[#071a45]">
                How it works
              </h2>

              <div className="mt-4 grid flex-1 grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-0">
                {steps.map((step, index) => (
                  <div
                    key={step.number}
                    className={`flex flex-col sm:px-5 sm:first:pl-0 sm:last:pr-0 ${
                      index > 0
                        ? "border-t border-[#071a45]/20 pt-4 sm:border-l sm:border-t-0 sm:pt-0"
                        : ""
                    }`}
                  >
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#f5c400] text-sm font-black text-[#071a45]">
                      {step.number}
                    </span>

                    <h3 className="mt-2 min-h-7 text-lg font-extrabold text-[#071a45]">
                      {step.title}
                    </h3>

                    <p className="mt-1 text-sm leading-relaxed text-[#33476c]">
                      {step.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* CASA PHILOSOPHY */}
            <div
              id="casa"
              className="flex h-full scroll-mt-8 flex-col rounded-3xl bg-[#071a45] p-6 text-white sm:p-8"
            >
              <p className="min-h-5 text-xs font-extrabold uppercase tracking-wider text-[#f5c400] sm:text-sm">
                Mi casa es tu casa
              </p>

              <h2 className="mt-1 min-h-[42px] text-3xl font-black tracking-tight">
                CASA Philosophy
              </h2>

              <div className="mt-4 grid flex-1 grid-cols-2 gap-y-6 sm:grid-cols-4 sm:gap-y-0">
                {casaValues.map((value, index) => (
                  <div
                    key={value.title}
                    className={`flex flex-col items-center px-2 text-center sm:px-3 ${
                      index % 2 === 1
                        ? "border-l border-white/30"
                        : index > 0
                          ? "sm:border-l sm:border-white/30"
                          : ""
                    }`}
                  >
                    <div className="flex h-10 items-center justify-center">
                      <CasaIcon name={value.icon} />
                    </div>

                    <h3 className="mt-2 min-h-7 text-sm font-extrabold sm:text-base">
                      <span className="text-[#f5c400]">{value.title.charAt(0)}</span>
                      {value.title.slice(1)}
                    </h3>

                    <p className="mt-1 text-sm leading-relaxed text-blue-100">
                      {value.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <SiteFooter />
      </main>
    </div>
  );
}
