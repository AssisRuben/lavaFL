import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "LavaFL", short_name: "LavaFL", start_url: "/painel", display: "standalone", lang: "pt-BR",
    background_color: "#06284f", theme_color: "#06284f",
    icons: [
      { src: "/icone-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icone-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
