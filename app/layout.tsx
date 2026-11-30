import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AppShell } from "@/components/AppShell";

export const metadata: Metadata = {
  title: "Parchi — Bolkar likho. Samajhkar lo.",
  description: "Voice-first prescription documentation assistant for busy OPDs. Synthetic-data prototype, not for clinical use.",
};

export const viewport: Viewport = { themeColor: "#0f4c4c", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
