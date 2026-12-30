import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "DormLoop",
    short_name: "DormLoop",
    description: "Черга на пральні машини в гуртожитку",
    lang: "uk",
    start_url: "/",
    display: "standalone",
    background_color: "#e6edf1",
    theme_color: "#e6edf1",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
