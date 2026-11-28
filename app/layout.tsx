import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { ThemeToggle } from "@/components/ThemeToggle";
import "./globals.css";

const sans = Geist({ subsets: ["latin"], variable: "--font-geist-sans" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" });

export const metadata: Metadata = {
  title: { default: "Syllabase · NC State course explorer", template: "%s · Syllabase" },
  description: "Browse NC State courses, prerequisite chains, schedules and instructors.",
};

// Runs before paint so the theme never flashes.
const themeScript = `try{var t=localStorage.getItem("theme");if(!t)t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-dvh font-sans antialiased">
        <header className="sticky top-0 z-20 border-b border-border bg-bg/85 backdrop-blur">
          <nav className="mx-auto flex h-14 max-w-5xl items-center gap-6 px-4">
            <Link href="/" className="flex items-baseline gap-1.5 font-semibold tracking-tight">
              <span className="text-accent">●</span> syllabase
            </Link>
            <div className="flex items-center gap-5 text-sm text-muted">
              <Link href="/subjects" className="hover:text-fg">
                Subjects
              </Link>
              <Link href="/saved" className="hover:text-fg">
                Saved
              </Link>
              <Link href="/about" className="hover:text-fg">
                About
              </Link>
            </div>
            <div className="ml-auto">
              <ThemeToggle />
            </div>
          </nav>
        </header>
        <main className="mx-auto max-w-5xl px-4 pt-8 pb-24">{children}</main>
        <footer className="mx-auto max-w-5xl border-t border-border px-4 py-8 text-sm text-muted">
          Made by Mordecai Mengesteab ·{" "}
          <a href="https://m16b.com" className="underline hover:text-fg">
            m16b.com
          </a>
          <span className="block pt-1 text-faint">
            Not affiliated with NC State. Always confirm requirements in the official catalog.
          </span>
        </footer>
      </body>
    </html>
  );
}
