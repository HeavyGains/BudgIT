import type { IconName } from "@/components/Icon";

export type NavItem = {
  href: string;
  label: string;
  icon: IconName;
};

/** Tabs on the phone's bottom bar. */
export const TAB_ITEMS: NavItem[] = [
  { href: "/", label: "Home", icon: "home" },
  { href: "/activity", label: "Activity", icon: "list" },
  { href: "/bills", label: "Bills", icon: "calendar" },
  { href: "/ask", label: "Ask", icon: "chat" },
  { href: "/more", label: "More", icon: "more" },
];

/** Screens that live under More on the phone. */
export const MORE_ITEMS: NavItem[] = [
  { href: "/review", label: "Review", icon: "check" },
  { href: "/questions", label: "Questions", icon: "inbox" },
  { href: "/accounts", label: "Accounts", icon: "wallet" },
  { href: "/plan", label: "Plan", icon: "plan" },
  { href: "/budget", label: "Budget", icon: "pie" },
  { href: "/settings", label: "Settings", icon: "gear" },
];

/** Every screen, in sidebar order, for desktop and tablet. */
export const SIDEBAR_ITEMS: NavItem[] = [
  ...TAB_ITEMS.filter((item) => item.href !== "/more"),
  ...MORE_ITEMS,
];

export function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  if (href === "/more") {
    return (
      pathname === "/more" ||
      MORE_ITEMS.some((item) => pathname.startsWith(item.href))
    );
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}
