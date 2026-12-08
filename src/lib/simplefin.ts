import type { FeedTx } from "./feed";
import { parseCents } from "./money";

/**
 * SimpleFIN Bridge (https://www.simplefin.org/protocol.html): you make a
 * setup token on the Bridge site, BudgIT claims it once for an access URL
 * (a URL with a user name and password in it), and reads /accounts with
 * that. Pure helpers here; the network and database calls are in
 * simplefin-db.ts.
 */

export type SfAccount = {
  id: string;
  name: string;
  /** The bank, like "SoFi". */
  bank: string;
  currency: string;
  /** As SimpleFIN reports it: money in the account (+) or owed (-). */
  balanceCents: number;
  balanceDate: string;
  transactions: FeedTx[];
};

/** Turns a pasted setup token into the URL to claim it at. Throws with a message to show. */
export function claimUrl(token: string): string {
  const raw = token.trim().replace(/\s+/g, "");
  if (!raw) throw new Error("Paste the setup token from the SimpleFIN Bridge site.");
  let url: URL;
  try {
    url = new URL(Buffer.from(raw, "base64").toString("utf8").trim());
  } catch {
    throw new Error("That doesn't look like a SimpleFIN setup token. Copy the whole token and try again.");
  }
  if (url.protocol !== "https:") throw new Error("That doesn't look like a SimpleFIN setup token.");
  return url.toString();
}

/** Splits an access URL into the URL to call and a Basic auth header, since fetch won't take a password in the URL. */
export function splitAccess(access: string): { base: string; auth: string } {
  const url = new URL(access.trim());
  if (url.protocol !== "https:" || !url.username) throw new Error("SimpleFIN sent back an access key BudgIT can't use.");
  const auth = "Basic " + Buffer.from(`${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`).toString("base64");
  url.username = "";
  url.password = "";
  return { base: url.toString().replace(/\/$/, ""), auth };
}

/** A UNIX time as a YYYY-MM-DD date on this computer's clock. */
export function epochDate(seconds: number): string {
  const d = new Date(seconds * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const cents = (v: unknown) => parseCents(String(v ?? "")) ?? 0;

/** Reads an /accounts reply (version 2, with the older org field as a fallback). */
export function parseAccountSet(json: unknown): { accounts: SfAccount[]; errors: string[] } {
  const set = (json ?? {}) as Record<string, unknown>;
  const errors = [
    ...((set.errlist as { msg?: string }[] | undefined) ?? []).map((e) => e?.msg ?? "").filter(Boolean),
    ...((set.errors as string[] | undefined) ?? []).filter((e) => typeof e === "string"),
  ];
  const banks = new Map(((set.connections as { conn_id: string; name: string }[] | undefined) ?? []).map((c) => [c.conn_id, c.name]));
  const accounts = ((set.accounts as Record<string, unknown>[] | undefined) ?? []).map((a): SfAccount => {
    const org = a.org as { name?: string } | undefined;
    return {
      id: String(a.id),
      name: String(a.name ?? "Account"),
      bank: banks.get(String(a.conn_id)) ?? org?.name ?? "",
      currency: String(a.currency ?? "USD"),
      balanceCents: cents(a.balance),
      balanceDate: epochDate(Number(a["balance-date"] ?? 0)),
      transactions: ((a.transactions as Record<string, unknown>[] | undefined) ?? []).map((t) => {
        const posted = Number(t.posted ?? 0);
        const pending = t.pending === true || !posted;
        return {
          id: String(t.id),
          date: epochDate(posted || Number(t.transacted_at ?? 0)),
          amountCents: cents(t.amount),
          description: String(t.description || t.payee || t.memo || ""),
          pending,
        };
      }),
    };
  });
  return { accounts, errors: [...new Set(errors)] };
}
