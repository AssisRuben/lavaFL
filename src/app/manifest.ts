import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Mino's Lava Jato", short_name: "Mino's", start_url: "/painel", display: "standalone", lang: "pt-BR",
    background_color: "#141414", theme_color: "#141414",
    icons: [
      { src: "/icone-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icone-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
