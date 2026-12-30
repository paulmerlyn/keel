import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Keel",
  description:
    "A rules-based portfolio steward with AI-assisted classification, evaluation, and recommendation features.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
