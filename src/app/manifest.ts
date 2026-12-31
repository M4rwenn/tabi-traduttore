import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Tabi — Traduttore per il Giappone",
    short_name: "Tabi",
    description: "Traduttore da viaggio per menu, voce, cartelli e cultura in Giappone.",
    start_url: "/",
    display: "standalone",
    background_color: "#f4efe6",
    theme_color: "#c23b22",
    lang: "it",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
