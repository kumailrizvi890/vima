import "./globals.css";

export const metadata = {
  title: "MotionField — image & idea to video, no subscription",
  description:
    "Your own Higgsfield-style studio: cinematic camera presets rendered free on your phone, plus HappyWan AI generation through your own OpenRouter key.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "MotionField" },
};
export const viewport = { themeColor: "#0a0a0b", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
