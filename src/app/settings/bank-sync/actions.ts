"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { connect, disconnect, setLinks, type Links } from "@/lib/simplefin-db";
import { syncBank } from "@/lib/sync-db";

const PAGE = "/settings/bank-sync";

/** Claims the pasted setup token. */
export async function connectBank(form: FormData) {
  let problem: string | null = null;
  try {
    await connect(await getDb(), String(form.get("token") ?? "").slice(0, 2000));
  } catch (e) {
    problem = e instanceof Error ? e.message : "Couldn't connect.";
  }
  redirect(problem ? `${PAGE}?error=${encodeURIComponent(problem)}` : `${PAGE}?note=connected`);
}

/** Saves which BudgIT account each bank account feeds. */
export async function saveLinks(form: FormData) {
  const links: Links = {};
  for (const [name, value] of form.entries()) {
    if (!name.startsWith("link:")) continue;
    const id = Number(value);
    if (Number.isInteger(id) && id > 0) links[name.slice(5)] = id;
  }
  const used = Object.values(links);
  if (new Set(used).size !== used.length) redirect(`${PAGE}?error=${encodeURIComponent("Two bank accounts point at the same BudgIT account. Pick a different one for each.")}`);
  await setLinks(await getDb(), links);
  revalidatePath(PAGE);
  redirect(`${PAGE}?note=saved`);
}

export async function disconnectBank() {
  await disconnect(await getDb());
  revalidatePath(PAGE);
  redirect(`${PAGE}?note=disconnected`);
}

/** Brings new transactions in now. */
export async function syncNow() {
  const result = await syncBank(await getDb());
  for (const path of ["/", "/activity", "/accounts", "/budget", "/bills", PAGE]) revalidatePath(path);
  redirect(result ? `${PAGE}?note=synced` : `${PAGE}?error=${encodeURIComponent("Pick at least one BudgIT account below and save first.")}`);
}
