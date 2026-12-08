export const CONDITIONS = [
  "New",
  "Like new",
  "Used — good condition",
];

export const HANDOVER_OPTIONS = [
  ["weekday_practice", "Weekday practice"],
  ["weekend_practice", "Weekend practice"],
  ["public_place", "Public place (e.g. a coffee shop or community centre)"],
] as const;

export const ADULT_SIZES = Array.from({ length: 22 }, (_, i) =>
  (3.5 + i * 0.5).toString()
);

export const YOUTH_SIZES = Array.from({ length: 26 }, (_, i) =>
  `${(1 + i * 0.5).toString()}Y`
);