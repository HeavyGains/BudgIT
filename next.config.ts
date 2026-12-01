import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Lets a phone on the same home Wi-Fi open the dev server by the PC's
  // local IP address (for example http://192.168.1.20:3000), or over
  // Tailscale (100.x.x.x).
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.*.*.*", "100.*.*.*", "*.local", "*.ts.net"],
};

export default nextConfig;
