"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { AddMenu } from "@/components/AddMenu";
import { Backdrop } from "@/components/Backdrop";
import { Brand } from "@/components/Brand";
import { Icon } from "@/components/Icon";
import { PrefToggles } from "@/components/PrefToggles";
import { SIDEBAR_ITEMS, TAB_ITEMS, isActive } from "@/lib/nav";

/**
 * Phone: top bar, one column, bottom tab bar and a floating plus button.
 * Desktop and tablet (900px and wider): left sidebar instead of tabs.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="shell">
      <Backdrop />
      <a className="skip-link" href="#main">
        Skip to content
      </a>

      <aside className="sidebar" aria-label="Main">
        <Link href="/" className="sidebar-brand">
          <Brand />
        </Link>
        <AddMenu variant="sidebar" />
        <nav>
          <ul className="sidebar-list">
            {SIDEBAR_ITEMS.map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="sidebar-link"
                    aria-current={active ? "page" : undefined}
                  >
                    <Icon name={item.icon} />
                    <span>{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="sidebar-foot">
          <PrefToggles />
        </div>
      </aside>

      <div className="frame">
        <header className="topbar">
          <Link href="/" className="topbar-brand">
            <Brand />
          </Link>
          <PrefToggles />
        </header>

        <main id="main" className="main" tabIndex={-1}>
          {children}
        </main>
      </div>

      <AddMenu variant="fab" />

      <nav className="tabbar" aria-label="Main">
        <ul>
          {TAB_ITEMS.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="tab"
                  aria-current={active ? "page" : undefined}
                >
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
