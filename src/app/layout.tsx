import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans_KR } from "next/font/google";
import { ThemeProvider } from "next-themes";
import "./globals.css";

const sans = IBM_Plex_Sans_KR({ weight: ["400", "500", "700"], preload: false, variable: "--font-plex-sans" });
const mono = IBM_Plex_Mono({ weight: ["400", "500", "700"], subsets: ["latin"], variable: "--font-plex-mono" });

export const metadata: Metadata = { title: { default: "용진솔루션", template: "%s · 용진솔루션" }, robots: { index: false, follow: false } };
export const viewport: Viewport = { viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <body><ThemeProvider attribute="data-theme" defaultTheme="system" enableSystem>{children}</ThemeProvider></body>
    </html>
  );
}
