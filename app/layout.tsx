import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Scholarship Agent", description: "College scholarship matching and tracking" };
export default function Root({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><body>{children}</body></html>);
}
