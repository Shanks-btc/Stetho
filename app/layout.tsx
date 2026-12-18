import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Stetho · your laptop tells the AI what's wrong",
  description:
    "Stetho reads your laptop's real sensors and logs, then answers with a repair screen built in OpenUI: live readings, ranked causes, one-tap questions and a fix plan you can verify with a re-scan.",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = { themeColor: "#070b10" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
