/**
 * Vendor cleanup and budget categories. Bank descriptions like
 * "TST*NAUTICAL BEAN - MO" become a clean vendor ("Nautical Bean"), and
 * each vendor gets a category from simple keyword rules. Your own choices
 * (vendor rules) win over these guesses. AI help for unknowns comes later.
 */

/**
 * BudgIT’s starting categories. Your own list lives in the categories
 * table (edited in Settings); the keyword guesses below use these names,
 * and each one follows its category through a rename.
 */
export const SPENDING = [
  "Housing", "Utilities", "Phone & internet", "Groceries", "Dining", "Gas & fuel", "Auto",
  "Insurance", "Subscriptions", "Shopping", "Home & garden", "Health", "Fitness", "Personal care",
  "Pets", "Entertainment", "Travel", "Education", "Payments to people", "Debt payments", "Fees",
] as const;
export const INCOME = ["Paycheck", "Interest", "Money from people", "Other income"] as const;
export const CATEGORIES: readonly string[] = [...SPENDING, ...INCOME];

/** Card processors put their tag in front of the real merchant: "SQ *HIGH TIDE", "SP ATHENA CLUB". */
const PROCESSOR = /^(roundup|tst|sq|py|sp|glf|4up|cc|google|paypal|pp|in|abc)\s*\*\s*|^sp\s+(?=\S)/i;

/** Known chains and services whose bank text is messy or varies by store. */
const ALIASES: [RegExp, string][] = [
  [/^amazon prime/i, "Amazon Prime"],
  [/^(amazon|amzn)/i, "Amazon"],
  [/^prime video/i, "Prime Video"],
  [/roku for hulu/i, "Hulu"],
  [/roku for disney/i, "Disney+"],
  [/^costco gas/i, "Costco Gas"],
  [/^costco/i, "Costco"],
  [/^cvs|^www\.cvs/i, "CVS"],
  [/^target/i, "Target"],
  [/^wal-?mart/i, "Walmart"],
  [/^mc ?donald/i, "McDonald's"],
  [/^arby/i, "Arby's"],
  [/^spotify/i, "Spotify"],
  [/^adobe|^illustrator/i, "Adobe"],
  [/^openai/i, "ChatGPT"],
  [/^anthropic/i, "Claude"],
  [/^(steamgames|valve corp)/i, "Steam"],
  [/^pgande|^pg&e/i, "PG&E"],
  [/^socal ?gas/i, "SoCalGas"],
  [/^conserv fue/i, "Conserv Fuel"],
  [/^the home depot/i, "The Home Depot"],
  [/^chick-fil-a/i, "Chick-fil-A"],
  [/^st of ca dmv/i, "CA DMV"],
  [/^city of morro ba/i, "City of Morro Bay"],
  [/^usaa/i, "USAA"],
];

const SMALL = new Set(["of", "the", "on", "and", "at", "a", "in", "for"]);

function titleCase(s: string): string {
  if (/[a-z]/.test(s)) return s; // already mixed case, like "Bayside Cafe"
  return s
    .toLowerCase()
    .split(" ")
    .map((w, i) => (i > 0 && SMALL.has(w) ? w : w.replace(/^[a-z]|(?<=[-/&])[a-z]/g, (c) => c.toUpperCase())))
    .join(" ");
}

/** The clean vendor name for a bank description. Never empty. */
export function cleanVendor(description: string, type = ""): string {
  let s = description.replace(/\s+/g, " ").trim();
  const person = s.match(/^Zelle®? Payment (?:to|from) (.+)$/i);
  if (person) return person[1].trim();
  if (type === "P2P") return s;
  while (PROCESSOR.test(s)) s = s.replace(PROCESSOR, "");
  s = s.replace(/^(\d+ )+(?=[a-z])/i, ""); // "6112 CONSERV FUE": a store number first
  for (const [re, name] of ALIASES) if (re.test(s)) return name;
  // "OPENAI *CHATGPT", "BLUECHEW* U1029": the brand is before the star.
  s = s.split("*")[0].trim() || s.replace(/\*/g, " ").trim();
  s = s
    .replace(/\s+-\s*\S{0,6}$/, "") // " - MO": a cut-off town name
    .replace(/\s+-$/, "")
    .split(" ")
    .filter((w, i, all) => !(/\d/.test(w) && (i > 0 || all.length > 1)) && !/^#/.test(w))
    .join(" ")
    .replace(/[\s,.-]+$/, "")
    .trim();
  return titleCase(s || description.trim());
}

/** Keyword guesses, checked against the clean vendor name, in order. */
const GUESSES: [RegExp, string][] = [
  [/propert|\bproper\b|\brent\b|appfolio/i, "Housing"],
  [/pg&e|socalgas|city of morro bay|waste conn|water/i, "Utilities"],
  [/t-mobile|astound|verizon|at&t|comcast|xfinity|zoleo|proton/i, "Phone & internet"],
  [/prime video|hulu|disney|netflix|spotify|youtube|apple tv|audible|amazon prime|adobe|chatgpt|claude|microsoft|alltrails|trailforks|tripo|airport simula/i, "Subscriptions"],
  [/costco gas|conserv fuel|shell|chevron|arco|maverik|76\b|speedway|love's|gasoline|\bgas\b|fuel|7-eleven/i, "Gas & fuel"],
  [/costco|albertsons|vons|ralphs|safeway|spencer|grocery|market|king soopers|macey|trader joe|whole foods|lucky/i, "Groceries"],
  [/gm financial|dmv|autozone|o'reilly|automotive|motors|firestone complete|parking|parkwhiz|pkg/i, "Auto"],
  [/usaa|geico|state farm|aaa/i, "Insurance"],
  [/chewy|paws|petco|petsmart|vet\b/i, "Pets"],
  [/cvs|pharmacy|dental|medical|family practice|laboratory|dermato|bluechew|walgreens/i, "Health"],
  [/planet fitness|gym/i, "Fitness"],
  [/barber|salon|ulta|athena club/i, "Personal care"],
  [/ace hardware|home depot|homegoods|harbor freight|lowe's|world market|mcmaster|laundromat/i, "Home & garden"],
  [/golf|steam|movie|tickets|kayak|casino|gondola|simracing/i, "Entertainment"],
  [/united|airline|hotel|lodge|inn\b|yyc|banff|town of|resort/i, "Travel"],
  [/collegeboard|school|tuition/i, "Education"],
  [/capital one|u\.s\. bank|loan/i, "Debt payments"],
  [/amazon|target|walmart|dollar|patagonia|tees|gifts|sporting goods|morromade|microsoft\*store/i, "Shopping"],
  [/cafe|grill|taco|pizza|burger|bbq|sushi|coffee|bean|bagel|bread|starbucks|mcdonald|arby|subway|chipotle|panda|wingstop|sonic|el pollo|jersey mike|chick-fil-a|in-n-out|domino|carls|a&w|restau|kitchen|bistro|eatery|bar\b|brew|pub|fish|smokehouse|crepe|cinnabon|freeze|tamales|quesadilla|wiener|shanty|siren|chart house|bubba|kuma|kumiko|robins|red robin|deli|diner|chocolat|cinnamon|wine|vend|taqueria|mediterr|thai|spurs|jacks/i, "Dining"],
];

/** A best guess at the budget category, or null when BudgIT can't tell. */
export function guessCategory(vendor: string, type: string, amountCents: number): string | null {
  if (type === "DIRECT_DEPOSIT") return "Paycheck";
  if (type === "INTEREST_EARNED") return "Interest";
  // Zelle and P2P to a person is real spending (rent split, family help...).
  if (type === "ZELLE" || type === "P2P") return amountCents < 0 ? "Payments to people" : "Money from people";
  if (type === "CHECK_DEPOSIT") return "Other income";
  for (const [re, category] of GUESSES) if (re.test(vendor)) return category;
  // A refund from a store keeps the store's category; other money in is income.
  return amountCents > 0 && type !== "DEBIT_CARD" ? "Other income" : null;
}

/** Your rule for one vendor: a new name, a category, or both. */
export type VendorRule = { match: string; vendor: string | null; category: string | null };

export type Labels = { vendorKey: string; vendor: string; category: string | null };

/**
 * Vendor and category for one row: your rule first, then the guess.
 * names maps a starting category to what you call it now; a guess whose
 * category you removed comes back as null.
 */
export function label(
  tx: { description: string; type: string; amountCents: number },
  rules: Map<string, VendorRule>,
  names?: Map<string, string>,
): Labels {
  const vendorKey = cleanVendor(tx.description, tx.type);
  const rule = rules.get(vendorKey.toLowerCase());
  const vendor = rule?.vendor || vendorKey;
  const guess = guessCategory(vendor, tx.type, tx.amountCents) ?? guessCategory(vendorKey, tx.type, tx.amountCents);
  const category = rule?.category ?? (guess && names ? (names.get(guess) ?? null) : guess);
  return { vendorKey, vendor, category };
}
