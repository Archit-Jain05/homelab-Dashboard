import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import IdleGuard from "@/components/IdleGuard";

// Self-hosted, Latin subsets of MoneyMind's faces (OFL, licences beside the files). No font requests leave the Pi.
const rubik = localFont({
  src: [
    { path: "./fonts/Rubik-Regular.woff", weight: "400" },
    { path: "./fonts/Rubik-Medium.woff", weight: "500" },
    { path: "./fonts/Rubik-SemiBold.woff", weight: "600" },
  ],
  variable: "--font-rubik",
});
const geistMono = localFont({ src: "./fonts/GeistMono.woff", weight: "100 900", variable: "--font-geist-mono" });

export const metadata: Metadata = { title: "homelab", description: "Dashboard for the home server" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#0b0b0c" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${rubik.variable} ${geistMono.variable}`}>
      <body>
        {children}
        <IdleGuard />
      </body>
    </html>
  );
}
