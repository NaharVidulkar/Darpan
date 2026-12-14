import type { Metadata } from "next";
import Link from "next/link";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";

export const metadata: Metadata = { title: "Darpan", description: "AI interview practice, resume skill-gap analysis and learning paths" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="min-h-screen font-sans">
        <header className="no-print sticky top-0 z-20 border-b border-white/8 bg-ink/70 backdrop-blur-lg">
          <nav className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
            <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
              <span className="h-2.5 w-2.5 rounded-full bg-mint shadow-[0_0_14px_#4dffb4]" />Darpan
            </Link>
            <div className="flex gap-2">
              <Link href="/dashboard" className="btn btn-ghost py-1.5">Dashboard</Link>
              <Link href="/setup" className="btn btn-ghost py-1.5">New interview</Link>
            </div>
          </nav>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
      </body>
    </html>
  );
}
