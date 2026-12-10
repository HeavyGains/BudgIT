import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, Inter } from "next/font/google";
import type { ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { RefreshOnReturn } from "@/components/RefreshOnReturn";
import { ServiceWorker } from "@/components/ServiceWorker";
import { PREFS_BOOT_SCRIPT } from "@/lib/prefs-boot";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-plex-mono",
});

export const metadata: Metadata = {
  title: { default: "BudgIT", template: "%s · BudgIT" },
  description: "Your budget forecaster: what is safe to pay today, and when the card hits $0.",
  appleWebApp: { capable: true, title: "BudgIT", statusBarStyle: "black-translucent" },
  applicationName: "BudgIT",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F6F8F3" },
    { media: "(prefers-color-scheme: dark)", color: "#0E1A13" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${plexMono.variable}`}
      data-privacy="off"
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: PREFS_BOOT_SCRIPT }} />
      </head>
      <body>
        <AppShell>{children}</AppShell>
        <ServiceWorker />
        <RefreshOnReturn />
      </body>
    </html>
  );
}
