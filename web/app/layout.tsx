import type { Metadata } from "next";
import { Inter_Tight } from "next/font/google";
import "./globals.css";
import IdleGuard from "@/components/IdleGuard";

const font = Inter_Tight({ subsets: ["latin"], variable: "--font-inter-tight" });

export const metadata: Metadata = { title: "homelab", description: "Dashboard for the home server" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={font.variable}>
      <body>
        {children}
        <IdleGuard />
      </body>
    </html>
  );
}
