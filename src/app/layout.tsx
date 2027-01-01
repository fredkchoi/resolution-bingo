import type { Metadata, Viewport } from "next";
// Fonts are bundled with the app, so they load without calling out to Google.
import "@fontsource/zilla-slab/600.css";
import "@fontsource/zilla-slab/700.css";
import "@fontsource/libre-franklin/400.css";
import "@fontsource/libre-franklin/500.css";
import "@fontsource/libre-franklin/600.css";
import "@fontsource/libre-franklin/700.css";
import "./globals.css";
import { FIRST_LOAD } from "@/lib/firstLoad";

export const metadata: Metadata = {
  title: "Resolution Bingo",
  description: "A new year's resolution bingo card for family and friends.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The script below marks <html> before the app starts, which React would otherwise report as a mismatch.
    <html lang="en" suppressHydrationWarning>
      <body>
        {children}
        <script dangerouslySetInnerHTML={{ __html: FIRST_LOAD }} />
      </body>
    </html>
  );
}
