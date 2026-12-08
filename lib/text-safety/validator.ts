import { Profanity } from "@2toad/profanity";

export type RejectionCategory =
  | "identity"
  | "inappropriate_content"
  | "commercial_payment"
  | "contact_details";

export type TextSafetyResult = {
  ok: boolean;
  category?: RejectionCategory;
  message?: string;
};

const profanity = new Profanity({ wholeWord: true, unicodeWordBoundaries: true });

// Existing high-priority additions for exploitation, child safety, threats
// and serious violence. Keep this list small and explicit.
const HIGH_RISK_TERMS = [
  "grooming",
  "trafficking",
  "sex trafficking",
  "child porn",
  "child pornography",
  "child exploitation",
  "sexual exploitation",
  "pedophile",
  "pedophilia",
  "incest",
  "rape",
  "kill you",
  "i will kill",
  "i will hurt you",
  "death threat",
  "white power",
  "racial supremacy",
  "ethnic cleansing",
  "heil hitler",
];

// Additional direct insults that the general profanity dictionary does not
// consistently include (for example, "idiot" and "stupid"). These are only
// applied to request/private conversation messages, not to people's names.
const DIRECT_INSULT_TERMS = [
  "idiot",
  "idiots",
  "idiotic",
  "stupid",
  "stupidity",
  "moron",
  "morons",
  "moronic",
  "dumb",
  "loser",
  "losers",
  "jerk",
  "jerks",
  "asshole",
  "assholes",
  "arsehole",
  "arseholes",
  "bastard",
  "bastards",
  "bitch",
  "bitches",
  "prick",
  "pricks",
  "jackass",
  "jackasses",
  "imbecile",
  "imbeciles",
  "scumbag",
  "scumbags",
  "douchebag",
  "douchebags",
  "shithead",
  "shitheads",
  "fuckwit",
  "fuckwits",
];

const RESERVED_IDENTITY = [
  "help2play", "help to play", "official", "authorized", "verified",
  "admin", "administrator", "superadmin", "administration", "moderator",
  "moderation", "mod", "support", "helpdesk", "customer service", "staff",
  "management", "security", "system",
];

// Pilot 1.0 identity protection: the ORSC identity and generic soccer roles,
// club labels and abbreviations do not belong in personal first/last names.
// Match whole tokens/phrases only: e.g. "SC" is blocked, while "Scott",
// "Schmidt" and "Scully" remain valid.
const PERSONAL_NAME_SOCCER_TERMS = [
  "oak ridges soccer club",
  "oak ridges sc",
  "oak ridges",
  "orsc",
  "soccer",
  "football",
  "futbol",
  "futsal",
  "club",
  "coach",
  "manager",
  "trainer",
  "team",
  "academy",
  "player",
  "athlete",
  "goalkeeper",
  "keeper",
  "striker",
  "defender",
  "midfielder",
  "referee",
  "league",
  "sc",
  "fc",
  "afc",
];

// A deliberately finite list of payment/commercial expressions. Flexible
// matching below accepts punctuation/spacing disguises and basic leetspeak
// without applying those substitutions to ordinary profanity or names.
// Terms that are clearly commercial/payment-related in both listings and
// requests. Generic words such as "buy", "cost", "price" and "money" are
// deliberately excluded from request messages to avoid blocking ordinary
// equipment-exchange conversation.
const REQUEST_COMMERCIAL_TERMS = [
  "sell", "sells", "selling", "for sale", "resale", "reselling",
  "paypal", "pay pal", "interac", "e transfer", "etransfer", "e tfr", "emt",
  "cash", "payment", "payments", "pay me", "pay by", "pay with",
  "pay the owner", "pay the giver", "pay directly",
  "send money", "money order", "bank transfer", "wire transfer",
  "western union", "cash app", "venmo", "zelle", "crypto", "bitcoin",
  "make an offer", "best offer",
];

// Public listings remain deliberately stricter because they are visible to
// everyone and should not contain buying/selling or pricing language.
const LISTING_ONLY_COMMERCIAL_TERMS = [
  "buy", "buys", "buying", "purchase", "purchases", "purchasing",
  "sale", "price", "priced", "pricing", "cost", "costs",
  "make an offer", "best offer",
];

const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
// Catch common spoken email spellings such as "name at example dot com".
// Keep the domain/TLD requirement to avoid flagging ordinary uses of "at".
const SPOKEN_EMAIL_PATTERN = /\b[a-z0-9][a-z0-9._%+-]*(?:\s+[a-z0-9][a-z0-9._%+-]*)*\s+at\s+[a-z0-9-]+(?:\s+dot\s+[a-z0-9-]+)+\b/i;
const URL_PATTERN = /(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|ca|net|org|io|co|app|me|info|biz)\b/i;
const SOCIAL_PATTERN = /(?:^|\s)@[a-z0-9_.]{2,}|\b(?:instagram|insta|snapchat|tiktok|facebook|telegram|whatsapp|discord)\s*[:@/]|\b(?:instagram|insta|snapchat|tiktok|facebook|telegram|whatsapp|discord)\s+at\s+[a-z0-9_.-]{2,}|\bdm\s+me\b/i;

const NUMBER_WORDS = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
  "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
  "seventeen", "eighteen", "nineteen", "twenty", "thirty", "forty", "fifty",
  "sixty", "seventy", "eighty", "ninety", "hundred", "thousand", "million",
  "and", "a",
];
const NUMBER_WORD_PATTERN = `(?:${NUMBER_WORDS.join("|")})`;
// A spoken amount must begin with an actual number word, not the articles or
// conjunctions "a" / "and". This prevents phrases like "for a great season"
// from being interpreted as a price.
const SPOKEN_NUMBER_SEQUENCE = `(?!(?:a|and)\\b)${NUMBER_WORD_PATTERN}(?:\\s+${NUMBER_WORD_PATTERN}){0,6}`;
const SPOKEN_MONEY_PATTERN = new RegExp(
  `\\b${SPOKEN_NUMBER_SEQUENCE}\\s+(?:(?:canadian|us)\\s+)?(?:dollars?|bucks?|cad|usd)\\b`,
  "i",
);
const SPOKEN_PRICE_CONTEXT_PATTERN = new RegExp(
  `\\b(?:only|worth|costs?|priced?\\s+at|price\\s+of|pay(?:\\s+you)?|give\\s+you|offer\\s+you)\\s+${SPOKEN_NUMBER_SEQUENCE}\\b(?!\\s+(?:years?|weeks?|days?|months?|hours?|minutes?|kids?|children?|players?|pairs?|cleats?|boots?))`,
  "i",
);
const NUMERIC_CURRENCY_PATTERN = /(?:[$€£]\s*\d{1,6}(?:[.,]\d{1,2})?|\b\d{1,6}(?:[.,]\d{1,2})?\s*(?:cad|usd|dollars?|bucks?)\b|\b(?:cad|usd)\s*\d{1,6}(?:[.,]\d{1,2})?\b)/i;
const NUMERIC_PRICE_CONTEXT_PATTERN = /\b(?:only|worth|costs?|priced?\s+at|price\s+of|for|pay(?:\s+you)?|give\s+you|offer\s+you)\s+\$?\s*\d{1,6}(?:[.,]\d{1,2})?\b(?!\s*(?:years?|weeks?|days?|months?|hours?|minutes?|kids?|children?|players?|pairs?|cleats?|boots?|seasons?))/i;

const SPOKEN_DIGIT_WORDS = ["zero", "oh", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const SPOKEN_PHONE_PATTERN = new RegExp(
  `(?<!\\p{L})(?:${SPOKEN_DIGIT_WORDS.join("|")})(?:[\\s,.;:/-]+(?:${SPOKEN_DIGIT_WORDS.join("|")})){6,}(?!\\p{L})`,
  "iu",
);
const NUMERIC_PHONE_PATTERN = /(?<!\p{L})\+?\d(?:[\s().,\-\/]*\d){6,}(?!\p{L})/gu;
const YEAR_RANGE_PATTERN = /^(?:19|20)\d{2}(?:\s*[-/]\s*|\s+)(?:19|20)\d{2}$/;

function normalize(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("en-CA").replace(/[\u200B-\u200D\uFEFF]/g, "");
}

function compact(value: string): string {
  return normalize(value).replace(/[^\p{L}\p{N}]/gu, "");
}

function identityFold(value: string): string {
  return normalize(value).replace(/[013457@!$]/g, (char) => ({
    "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "!": "i", "$": "s",
  })[char] ?? char);
}

function commercialFold(value: string): string {
  return normalize(value).replace(/[0134578@!]/g, (char) => ({
    "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", "!": "i",
  })[char] ?? char);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function flexibleWholePhrasePattern(term: string): RegExp {
  const flexibleWords = term.trim().split(/\s+/).map((word) =>
    [...word].map(escapeRegExp).join("[^\\p{L}\\p{N}]*"),
  );
  const phrase = flexibleWords.join("[^\\p{L}\\p{N}]+");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${phrase}($|[^\\p{L}\\p{N}])`, "iu");
}

const reservedIdentityPatterns = RESERVED_IDENTITY.map(flexibleWholePhrasePattern);
const personalNameSoccerPatterns = PERSONAL_NAME_SOCCER_TERMS.map(flexibleWholePhrasePattern);
const directInsultPatterns = DIRECT_INSULT_TERMS.map(flexibleWholePhrasePattern);
const requestCommercialPatterns = REQUEST_COMMERCIAL_TERMS.map(flexibleWholePhrasePattern);
const listingOnlyCommercialPatterns = LISTING_ONLY_COMMERCIAL_TERMS.map(flexibleWholePhrasePattern);

function containsReservedIdentity(value: string): boolean {
  const folded = identityFold(value);
  return reservedIdentityPatterns.some((pattern) => pattern.test(folded));
}

function containsPersonalNameSoccerTerm(value: string): boolean {
  const folded = identityFold(value);
  return personalNameSoccerPatterns.some((pattern) => pattern.test(folded));
}

function impersonatesHelp2Play(value: string): boolean {
  const folded = compact(identityFold(value));
  const hasBrand = folded.includes("help2play") || folded.includes("helptoplay");
  if (!hasBrand) return false;
  return /(?:admin|administrator|moderator|moderation|support|helpdesk|staff|official|verified|security|management)/i.test(folded);
}

function hasInappropriateContent(value: string): boolean {
  const text = normalize(value);
  if (profanity.exists(text)) return true;
  const spaced = text.replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim();
  return HIGH_RISK_TERMS.some((term) => {
    const normalizedTerm = normalize(term);
    if (normalizedTerm.includes(" ")) return spaced.includes(normalizedTerm);
    const disguised = normalizedTerm.split("").map((character) => escapeRegExp(character)).join("[^\\p{L}\\p{N}]*");
    return new RegExp(`(^|[^\\p{L}\\p{N}])${disguised}($|[^\\p{L}\\p{N}])`, "iu").test(text);
  });
}

function hasDirectInsult(value: string): boolean {
  const text = normalize(value);
  return directInsultPatterns.some((pattern) => pattern.test(text));
}

function hasCommercialContent(value: string, strictListing = false): boolean {
  const original = normalize(value);
  const folded = commercialFold(value);
  const words = folded.replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim();

  if (requestCommercialPatterns.some((pattern) => pattern.test(folded))) return true;
  if (strictListing && listingOnlyCommercialPatterns.some((pattern) => pattern.test(folded))) return true;
  if (NUMERIC_CURRENCY_PATTERN.test(original) || NUMERIC_PRICE_CONTEXT_PATTERN.test(original)) return true;
  if (SPOKEN_MONEY_PATTERN.test(words) || SPOKEN_PRICE_CONTEXT_PATTERN.test(words)) return true;
  return false;
}

function hasNumericPhoneNumber(value: string): boolean {
  const matches = value.match(NUMERIC_PHONE_PATTERN) ?? [];
  return matches.some((match) => {
    const phoneCandidate = match.replace(/[()]/g, "").trim();
    if (YEAR_RANGE_PATTERN.test(phoneCandidate)) return false;
    return phoneCandidate.replace(/\D/g, "").length >= 7;
  });
}

function hasContactDetails(value: string): boolean {
  return hasNumericPhoneNumber(value)
    || SPOKEN_PHONE_PATTERN.test(normalize(value))
    || EMAIL_PATTERN.test(value)
    || SPOKEN_EMAIL_PATTERN.test(normalize(value))
    || URL_PATTERN.test(value)
    || SOCIAL_PATTERN.test(value);
}

function reject(category: RejectionCategory, message: string): TextSafetyResult {
  return { ok: false, category, message };
}

function validateCommunityText(value: string): TextSafetyResult {
  if (hasInappropriateContent(value)) {
    return reject("inappropriate_content", "This text can't be posted. Please check it follows our community rules.");
  }
  if (impersonatesHelp2Play(value)) {
    return reject("identity", "This text can't be posted. Please check it follows our community rules.");
  }
  return { ok: true };
}

export function validateName(value: string): TextSafetyResult {
  if (containsReservedIdentity(value) || containsPersonalNameSoccerTerm(value)) {
    return reject("identity", "This name can't be used. Please enter your own name.");
  }
  if (hasInappropriateContent(value)) {
    return reject("inappropriate_content", "This name can't be used. Please enter your own name.");
  }
  return { ok: true };
}

export function validateTeam(value: string): TextSafetyResult {
  return validateCommunityText(value);
}

export function validatePublicListing(brand: string | null, description: string | null): TextSafetyResult {
  for (const value of [brand ?? "", description ?? ""]) {
    const community = validateCommunityText(value);
    if (!community.ok) return community;
    if (hasCommercialContent(value, true)) {
      return reject("commercial_payment", "Listings cannot include payment requests or personal contact details.");
    }
    if (hasContactDetails(value)) {
      return reject("contact_details", "Listings cannot include payment requests or personal contact details.");
    }
  }
  return { ok: true };
}

export function validateRequestMessage(value: string, accepted: boolean): TextSafetyResult {
  const community = validateCommunityText(value);
  if (!community.ok) return community;
  if (hasDirectInsult(value)) {
    return reject("inappropriate_content", "This text can't be posted. Please check it follows our community rules.");
  }
  if (hasCommercialContent(value)) {
    return reject("commercial_payment", accepted
      ? "Payment requests and commercial activity are not allowed."
      : "Requests cannot include payment or contact details. Contact information can be exchanged after a request is accepted.");
  }
  if (!accepted && hasContactDetails(value)) {
    return reject("contact_details", "Requests cannot include payment or contact details. Contact information can be exchanged after a request is accepted.");
  }
  return { ok: true };
}
