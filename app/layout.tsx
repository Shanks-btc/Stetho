import type { Metadata, Viewport } from "next";
import "@fontsource-variable/manrope";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Stetho · your laptop tells the AI what's wrong",
  description:
    "Stetho reads your laptop's real sensors and logs, then answers with a repair screen built in OpenUI: live readings, ranked causes, one-tap questions and a fix plan you can verify with a re-scan.",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = { themeColor: "#0b1f2b" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
