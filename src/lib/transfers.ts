/**
 * Transfer detection. Money that only moves between your own accounts,
 * or passes straight through checking, is not spending or income, so it
 * is kept out of the totals. Rules run on type and description, plus one
 * pass that pairs money in with the same amount going straight back out.
 */
import type { AccountKind } from "./accounts";

export type Flow = "normal" | "transfer";

export type TxFacts = {
  id: number;
  postedOn: string; // YYYY-MM-DD
  description: string;
  type: string;
  amountCents: number;
  /** The account the row was imported into. */
  accountKind?: AccountKind;
};

/** An account you hold, so payments to it can be recognised by name. */
export type HeldAccount = { name: string; institution: string | null; kind: AccountKind };

export type Verdict = { flow: Flow; note: string | null; pairId: number | null };

/** Brokerages and exchanges: money sent there is investing, not spending. */
const INVESTING = /securities|coinbase|robinhood|fidelity|vanguard|schwab|webull|kraken|gemini|crypto\.com|e\*?trade|acorns|stash/i;

/** Words too common to identify an account by. */
const STOP = new Set(["bank", "credit", "federal", "union", "money", "other", "account", "savings", "checking", "sofi", "cash", "the"]);

/** Pass-through pairs: at least this much, back out within this many days. */
const PASS_MIN_CENTS = 100_00;
const PASS_DAYS = 3;
const NOT_PASS_IN = new Set(["DIRECT_DEPOSIT", "INTEREST_EARNED"]);
// Paying a person (Zelle, P2P) or by check is a real payment with a budget
// category, even when the same amount just came in.
const NOT_PASS_OUT = new Set(["DEBIT_CARD", "ROUNDUP", "ZELLE", "P2P", "CHECK"]);

function words(account: HeldAccount): string[] {
  return [account.institution, account.name]
    .map((s) => (s ?? "").toLowerCase().match(/[a-z0-9]+/)?.[0] ?? "")
    .filter((w) => w.length >= 4 && !STOP.has(w));
}

/** The rule for one row on its own, or null when it looks like real spending or income. */
export function ruleFor(tx: TxFacts, held: HeldAccount[] = []): string | null {
  const d = tx.description.toLowerCase();
  const into = tx.amountCents < 0;
  if (tx.type === "ROUNDUP") return "Round-up to savings";
  if (d.includes("vault")) return into ? "To savings (Vault)" : "From savings (Vault)";
  if (tx.type === "CREDIT_CARD_DIRECT_PAYMENT" || /\bcc pay\b|credit card/.test(d)) return "Card payment";
  // On the card's own statement, the payment you sent shows as money in.
  if (tx.accountKind === "credit_card" && !into && /payment|autopay|thank you/.test(d)) return "Card payment";
  if (tx.type === "ATM") return into ? "ATM to Cash" : "Cash deposit";
  // A paycheck or interest is income even when the payer's name matches
  // one of your accounts, like an employer's 401(k) plan named after it.
  if (tx.type === "DIRECT_DEPOSIT" || tx.type === "INTEREST_EARNED") return null;
  for (const account of held) {
    // 401(k) money moves through paystubs (PR 13), not checking.
    if (account.kind === "cash" || account.kind === "retirement") continue;
    if (words(account).some((w) => d.startsWith(w) || d.includes(` ${w}`))) {
      return into ? `To ${account.name}` : `From ${account.name}`;
    }
  }
  if (into && INVESTING.test(d)) return "Into investments";
  return null;
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

/**
 * Decides every row. Rows are paired as a pass-through when money comes
 * in and the same amount leaves within a few days to another account of
 * yours, like a deposit sent straight on to a brokerage. Each row is used in at most one pair.
 */
export function detectTransfers(rows: TxFacts[], held: HeldAccount[] = []): Map<number, Verdict> {
  const out = new Map<number, Verdict>();
  const open: TxFacts[] = [];
  for (const tx of rows) {
    const note = ruleFor(tx, held);
    out.set(tx.id, note ? { flow: "transfer", note, pairId: null } : { flow: "normal", note: null, pairId: null });
    // Card rows never pass through: a purchase is not money moving on.
    if (!note && tx.accountKind !== "credit_card" && Math.abs(tx.amountCents) >= PASS_MIN_CENTS) open.push(tx);
  }
  const sorted = [...open].sort((a, b) => a.postedOn.localeCompare(b.postedOn) || a.id - b.id);
  const used = new Set<number>();
  for (const inflow of sorted) {
    if (inflow.amountCents <= 0 || NOT_PASS_IN.has(inflow.type) || used.has(inflow.id)) continue;
    const outflow = sorted.find(
      (o) =>
        !used.has(o.id) &&
        o.amountCents === -inflow.amountCents &&
        !NOT_PASS_OUT.has(o.type) &&
        o.postedOn >= inflow.postedOn &&
        daysBetween(inflow.postedOn, o.postedOn) <= PASS_DAYS,
    );
    if (!outflow) continue;
    used.add(inflow.id).add(outflow.id);
    out.set(inflow.id, { flow: "transfer", note: "Pass-through in", pairId: outflow.id });
    out.set(outflow.id, { flow: "transfer", note: "Pass-through out", pairId: inflow.id });
  }
  return out;
}
