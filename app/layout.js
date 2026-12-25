import "./globals.css";

export const metadata = {
  title: "vima. — From idea to final piece, in minutes",
  description: "Vima: the free AI studio. Real AI video from Wan, FramePack, LTX and Hunyuan, director brain, judge-scored. $0, no card.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Vima" },
};
export const viewport = { themeColor: "#0a0908", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
