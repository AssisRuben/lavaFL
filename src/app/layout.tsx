import type { Metadata, Viewport } from "next";
import { Barlow, Montserrat } from "next/font/google";
import "./globals.css";

const barlow = Barlow({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-barlow" });
const montserrat = Montserrat({ subsets: ["latin"], weight: ["600", "700", "800", "900"], style: ["normal", "italic"], variable: "--font-montserrat" });

export const metadata: Metadata = {
  title: { default: "Mino's Lava Jato", template: "%s | Mino's Lava Jato" },
  description: "Agende a lavagem do seu carro.",
  robots: { index: false },
  appleWebApp: { capable: true, title: "Mino's" },
};
export const viewport: Viewport = { themeColor: "#141414", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className={`${barlow.variable} ${montserrat.variable} antialiased`}>
      <body className="min-h-dvh font-sans">{children}</body>
    </html>
  );
}
