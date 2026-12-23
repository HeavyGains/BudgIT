import type { Metadata } from "next";
import { PrivacySwitch, ThemePicker } from "@/components/PrefToggles";
import Link from "next/link";
import { Screen } from "@/components/Screen";
import { getDb } from "@/db";
import { aiConfigured, monthlyCap, monthSpend } from "@/lib/ai";
import { formatMicros } from "@/lib/ai-cost";
import { isConnected } from "@/lib/simplefin-db";
import { saveCap } from "./actions";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const db = await getDb();
  const bankConnected = await isConnected(db);
  const [spend, cap] = await Promise.all([monthSpend(db), monthlyCap(db)]);
  return (
    <Screen title="Settings">
      <section className="card setting">
        <div>
          <h2>Theme</h2>
          <p className="muted">Saved on this device.</p>
        </div>
        <ThemePicker />
      </section>

      <section className="card setting">
        <div>
          <h2>Privacy blur</h2>
          <p className="muted">
            Blurs every amount when someone is looking over your shoulder.
            Try it: <span className="amount">$1,234.56</span>
          </p>
        </div>
        <PrivacySwitch />
      </section>

      <section className="card setting">
        <div>
          <h2>Accounts</h2>
          <p className="muted">
            Checking, the SoFi card, savings, cash, 401(k) and other holdings,
            plus your safety buffer.
          </p>
        </div>
        <Link href="/accounts" className="button">
          Manage accounts
        </Link>
      </section>
      <section className="card setting">
        <div>
          <h2>Bank sync</h2>
          <p className="muted">Bring transactions in from your bank automatically through SimpleFIN, instead of CSV files.</p>
        </div>
        <Link href="/settings/bank-sync" className="button">
          {bankConnected ? "Sync now" : "Set up bank sync"}
        </Link>
      </section>
      <section className="card setting">
        <div>
          <h2>Categories</h2>
          <p className="muted">Add, rename or remove the budget categories transactions are sorted into.</p>
        </div>
        <Link href="/settings/categories" className="button">
          Edit categories
        </Link>
      </section>
      <section className="card setting">
        <div>
          <h2>Pay stubs</h2>
          <p className="muted">Taxes, 401(k), HSA and insurance taken out of your paycheck, so they count as spending.</p>
        </div>
        <Link href="/settings/paystubs" className="button">
          Edit pay stubs
        </Link>
      </section>
      <section className="card setting">
        <div>
          <h2>AI cost</h2>
          <p className="muted">
            This month: <span className="amount">{formatMicros(spend.micros)}</span> over {spend.calls}{" "}
            {spend.calls === 1 ? "call" : "calls"}. BudgIT stops asking Claude once it reaches the cap.
            {!aiConfigured() && (
              <>
                {" "}No API key yet, so nothing is sent. To turn AI on, put <code>ANTHROPIC_API_KEY=</code> and your
                key in a file named <code>.env.local</code> in the BudgIT folder, then restart{" "}
                <code>npm run dev</code>.
              </>
            )}
          </p>
        </div>
        <form action={saveCap} className="cap-form">
          <label htmlFor="cap">Monthly cap, $</label>
          <input id="cap" name="cap" inputMode="decimal" defaultValue={(cap / 1_000_000).toFixed(2)} required />
          <button className="button">Save cap</button>
        </form>
      </section>
    </Screen>
  );
}
