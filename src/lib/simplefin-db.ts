import "server-only";
import { eq, inArray } from "drizzle-orm";
import type { getDb } from "@/db";
import { settings } from "@/db/schema";
import { claimUrl, parseAccountSet, splitAccess, type SfAccount } from "./simplefin";

type Db = Awaited<ReturnType<typeof getDb>>;

/**
 * The access URL is the key to your bank data. It lives only in budgit.db
 * (git-ignored), is never sent to the browser, and is never logged.
 */
const ACCESS = "simplefin_access";
/** Which BudgIT account each SimpleFIN account feeds: { [simplefinId]: accountId }. */
const LINKS = "simplefin_links";

export type Links = Record<string, number>;

async function getSetting(db: Db, key: string): Promise<string | null> {
  const [row] = await db.select().from(settings).where(eq(settings.key, key));
  return row?.value ?? null;
}

async function setSetting(db: Db, key: string, value: string) {
  await db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
}

export async function isConnected(db: Db): Promise<boolean> {
  return Boolean(await getSetting(db, ACCESS));
}

export async function getLinks(db: Db): Promise<Links> {
  try {
    const parsed = JSON.parse((await getSetting(db, LINKS)) ?? "{}");
    return parsed && typeof parsed === "object" ? (parsed as Links) : {};
  } catch {
    return {};
  }
}

export async function setLinks(db: Db, links: Links) {
  await setSetting(db, LINKS, JSON.stringify(links));
}

/** Claims a setup token and saves the access URL. Throws with a message to show. */
export async function connect(db: Db, token: string): Promise<void> {
  const url = claimUrl(token);
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "Content-Length": "0" }, signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new Error("Couldn't reach SimpleFIN. Check the internet connection and try again.");
  }
  if (res.status === 403) throw new Error("That token was already used or has expired. Make a new setup token on the SimpleFIN site and paste it here.");
  if (!res.ok) throw new Error(`SimpleFIN said no (error ${res.status}). Try a new setup token.`);
  const access = (await res.text()).trim();
  splitAccess(access); // checks it is usable
  await setSetting(db, ACCESS, access);
}

/** Forgets the access URL and the account links. Rows already synced stay. */
export async function disconnect(db: Db) {
  await db.delete(settings).where(inArray(settings.key, [ACCESS, LINKS]));
}

/**
 * Reads accounts from SimpleFIN. SimpleFIN allows about 24 calls a day, so
 * callers keep this to page loads you ask for and the sync itself.
 */
export async function fetchAccounts(
  db: Db,
  opts: { balancesOnly?: boolean; startDate?: string; accountIds?: string[] } = {},
): Promise<{ accounts: SfAccount[]; errors: string[] }> {
  const access = await getSetting(db, ACCESS);
  if (!access) return { accounts: [], errors: ["Not connected."] };
  const { base, auth } = splitAccess(access);
  const query = new URLSearchParams({ version: "2" });
  if (opts.balancesOnly) query.set("balances-only", "1");
  if (opts.startDate) query.set("start-date", String(Math.floor(Date.parse(`${opts.startDate}T00:00:00`) / 1000)));
  for (const id of opts.accountIds ?? []) query.append("account", id);
  let res: Response;
  try {
    res = await fetch(`${base}/accounts?${query}`, { headers: { Authorization: auth }, cache: "no-store", signal: AbortSignal.timeout(60_000) });
  } catch {
    return { accounts: [], errors: ["Couldn't reach SimpleFIN. Check the internet connection and try again."] };
  }
  if (res.status === 403) return { accounts: [], errors: ["SimpleFIN turned this connection off. Disconnect, then connect again with a new setup token."] };
  if (!res.ok) return { accounts: [], errors: [`SimpleFIN had a problem (error ${res.status}). Try again later.`] };
  return parseAccountSet(await res.json());
}
