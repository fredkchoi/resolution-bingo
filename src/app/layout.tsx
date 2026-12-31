import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Resolution Bingo",
  description: "A family New Year's resolution bingo.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
