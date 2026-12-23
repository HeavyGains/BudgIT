import "server-only";
import { getDb } from "@/db";
import { saveMonthForecast } from "./actuals-db";
import { localToday } from "./bills";
import { refreshBills } from "./bills-db";
import { refreshVendors } from "./vendors-db";
import { SAVE_BY_DAY } from "./actuals";

const HOUR = 3_600_000;

async function check() {
  try {
    const today = localToday();
    if (Number(today.slice(8)) > SAVE_BY_DAY) return;
    const db = await getDb();
    await refreshVendors(db);
    await refreshBills(db);
    if (await saveMonthForecast(db, today)) console.log(`Saved the forecast for ${today.slice(0, 7)}.`);
  } catch (error) {
    // Home and Budget try again on the next visit.
    console.error("Could not save this month's forecast:", error);
  }
}

/** Checks shortly after the server starts, then every hour. */
export function startMonthlyForecast() {
  setTimeout(check, 30_000).unref();
  setInterval(check, HOUR).unref();
}
