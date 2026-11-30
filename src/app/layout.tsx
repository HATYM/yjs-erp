import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "용진솔루션 통합 업무 시스템" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="ko"><body>{children}</body></html>;
}
