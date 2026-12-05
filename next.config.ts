import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Lets a phone on the same home Wi-Fi open the dev server by the PC's
  // local IP address (for example http://192.168.1.20:3000), or over
  // Tailscale (100.x.x.x).
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
  // Card statement PDFs are about 400 KB each; a year of them fits.
  experimental: { serverActions: { bodySizeLimit: "16mb" } },
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.*.*.*", "100.*.*.*", "*.local", "**.ts.net"],
};

export default nextConfig;
