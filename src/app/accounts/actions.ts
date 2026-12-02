"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { accounts, balances, positions } from "@/db/schema";
import { isAccountKind, isPriced, todayISO } from "@/lib/accounts";
import { parseCents } from "@/lib/money";
import { parseQuantity, parseSymbol } from "@/lib/prices";

function fail(message: string): never {
  redirect(`/accounts?error=${encodeURIComponent(message)}`);
}

function text(form: FormData, key: string): string {
  return String(form.get(key) ?? "").trim();
}

/** Blank -> null, otherwise cents, or stop with a message. */
function optionalCents(form: FormData, key: string, label: string) {
  const raw = text(form, key);
  if (raw === "") return null;
  const cents = parseCents(raw);
  if (cents === null) fail(`${label} must be an amount like 500 or 1,234.56.`);
  return cents;
}

function dueDay(form: FormData) {
  const raw = text(form, "dueDay");
  if (raw === "") return null;
  const day = Number(raw);
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    fail("Due day must be a day of the month, 1 to 31.");
  }
  return day;
}

function date(form: FormData) {
  const raw = text(form, "asOf") || todayISO();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) fail("Pick a date for the balance.");
  return raw;
}

function accountId(form: FormData) {
  const id = Number(form.get("id"));
  if (!Number.isInteger(id) || id < 1) fail("That account was not found.");
  return id;
}

function done(): never {
  revalidatePath("/accounts");
  redirect("/accounts");
}

/** The coin or ticker rows filled in on the Add form. */
function coinRows(form: FormData) {
  const rows: { symbol: string; quantity: string }[] = [];
  for (let i = 0; form.has(`symbol${i}`); i++) {
    const rawSymbol = text(form, `symbol${i}`);
    const rawQuantity = text(form, `quantity${i}`);
    if (!rawSymbol && !rawQuantity) continue;
    const symbol = parseSymbol(rawSymbol);
    const quantity = parseQuantity(rawQuantity);
    if (!symbol) fail(`Row ${i + 1}: enter a symbol like BTC or VTI.`);
    if (quantity === null) fail(`Row ${i + 1}: enter how many ${symbol} you hold.`);
    if (Number(quantity) > 0) rows.push({ symbol, quantity });
  }
  return rows;
}

export async function addAccount(form: FormData) {
  const kind = text(form, "kind");
  if (!isAccountKind(kind)) fail("Pick what kind of account it is.");
  const priced = isPriced(kind);
  // Crypto and stocks are named after the exchange, wallet or brokerage.
  const name = priced ? text(form, "place") : text(form, "name");
  if (!name) fail(priced ? "Enter the exchange, wallet or brokerage." : "Give the account a name.");
  const coins = priced ? coinRows(form) : [];
  const buffer = kind === "checking" ? optionalCents(form, "buffer", "Buffer") : null;
  const due = kind === "credit_card" ? dueDay(form) : null;
  const balance = priced ? null : optionalCents(form, "balance", "Balance");
  const asOf = date(form);

  const db = await getDb();
  await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(accounts)
      .values({
        name,
        kind,
        institution: priced ? null : text(form, "institution") || null,
        bufferCents: buffer,
        dueDay: due,
      })
      .returning({ id: accounts.id });
    if (balance !== null) {
      await tx.insert(balances).values({ accountId: row.id, asOf, balanceCents: balance });
    }
    for (const coin of coins) {
      await tx
        .insert(positions)
        .values({ accountId: row.id, ...coin })
        .onConflictDoUpdate({
          target: [positions.accountId, positions.symbol],
          set: { quantity: coin.quantity },
        });
    }
  });
  done();
}

export async function updateAccount(form: FormData) {
  const id = accountId(form);
  const name = text(form, "name");
  if (!name) fail("Give the account a name.");
  const db = await getDb();
  const [current] = await db.select().from(accounts).where(eq(accounts.id, id));
  if (!current) fail("That account was not found.");
  await db
    .update(accounts)
    .set({
      name,
      institution: text(form, "institution") || null,
      bufferCents:
        current.kind === "checking" ? optionalCents(form, "buffer", "Buffer") : null,
      dueDay: current.kind === "credit_card" ? dueDay(form) : null,
    })
    .where(eq(accounts.id, id));
  done();
}

export async function recordBalance(form: FormData) {
  const id = accountId(form);
  const balance = optionalCents(form, "balance", "Balance");
  if (balance === null) fail("Enter the balance.");
  const db = await getDb();
  await db.insert(balances).values({ accountId: id, asOf: date(form), balanceCents: balance });
  done();
}

/** Hides an account but keeps its history. */
export async function archiveAccount(form: FormData) {
  const db = await getDb();
  await db.update(accounts).set({ archived: true }).where(eq(accounts.id, accountId(form)));
  done();
}

/** Sets how many coins or shares of one symbol an account holds. 0 removes it. */
export async function setPosition(form: FormData) {
  const id = accountId(form);
  const symbol = parseSymbol(text(form, "symbol"));
  if (!symbol) fail("Enter a symbol like BTC or VTI.");
  const quantity = parseQuantity(text(form, "quantity"));
  if (quantity === null) fail("Enter how many you hold, like 0.5 or 12.");
  const db = await getDb();
  const where = and(eq(positions.accountId, id), eq(positions.symbol, symbol));
  if (Number(quantity) === 0) {
    await db.delete(positions).where(where);
  } else {
    await db
      .insert(positions)
      .values({ accountId: id, symbol, quantity })
      .onConflictDoUpdate({
        target: [positions.accountId, positions.symbol],
        set: { quantity, updatedAt: new Date().toISOString() },
      });
  }
  done();
}
