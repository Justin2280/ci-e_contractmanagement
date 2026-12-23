import type { Metadata } from "next";
import { Geist_Mono, Instrument_Sans, Space_Grotesk } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";

// Huisstijl: Instrument Sans voor tekst, Space Grotesk voor koppen (zoals op ci-engineers.com).
const instrumentSans = Instrument_Sans({ variable: "--font-instrument-sans", subsets: ["latin"] });
const spaceGrotesk = Space_Grotesk({ variable: "--font-space-grotesk", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Contractbeheer", template: "%s · Contractbeheer" },
  description: "Contractmanagement CI-Engineers",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="nl" className={`${instrumentSans.variable} ${spaceGrotesk.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-page text-foreground">
        {children}
        <Toaster richColors position="top-right" />
      </body>
    </html>
  );
}
