import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "BudgIT",
    short_name: "BudgIT",
    description: "Budget forecaster",
    start_url: "/",
    display: "standalone",
    background_color: "#F6F8F3",
    theme_color: "#1F7A4D",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
