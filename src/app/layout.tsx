import type { Metadata } from "next";
import { cookies } from "next/headers";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";
import { ThemeProvider } from "@/components/theme-provider";
import { ACCENT_COOKIE, parseAccent } from "@/lib/accent";

export const metadata: Metadata = {
  title: "CRM Детроид",
  description: "CRM-система для логистической компании «Детроид»",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Акцент хранится в cookie — ставим его на <html> на сервере, без мигания.
  const accent = parseAccent((await cookies()).get(ACCENT_COOKIE)?.value);
  return (
    <html lang="ru" data-accent={accent} suppressHydrationWarning>
      <body className="min-h-screen bg-background font-sans antialiased">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
