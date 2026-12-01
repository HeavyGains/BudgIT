import type { Metadata } from "next";
import { PrivacySwitch, ThemePicker } from "@/components/PrefToggles";
import { EmptyState, Screen } from "@/components/Screen";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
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

      <EmptyState
        title="Accounts"
        body="Checking, the SoFi card, savings, cash, 401(k), crypto and stocks, plus your safety buffer."
        pr="PR 2"
      />
    </Screen>
  );
}
