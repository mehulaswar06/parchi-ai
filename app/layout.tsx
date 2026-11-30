import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Parchi — The doctor speaks. The patient understands.",
  description: "Parchi turns a doctor's spoken instructions into a doctor-approved prescription and patient audio in Hindi or Marathi. Healthcare documentation prototype — not for clinical use.",
};

export const viewport: Viewport = { themeColor: "#0f4c4c", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
      </body>
    </html>
  );
}
