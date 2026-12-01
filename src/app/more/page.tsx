import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { Screen } from "@/components/Screen";
import { MORE_ITEMS } from "@/lib/nav";

export const metadata: Metadata = { title: "More" };

export default function MorePage() {
  return (
    <Screen title="More">
      <ul className="card link-list">
        {MORE_ITEMS.map((item) => (
          <li key={item.href}>
            <Link href={item.href} className="link-row">
              <Icon name={item.icon} />
              <span>{item.label}</span>
              <Icon name="chevron" size={18} />
            </Link>
          </li>
        ))}
      </ul>
    </Screen>
  );
}
