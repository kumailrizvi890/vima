import "./globals.css";

export const metadata = {
  title: "vima: From idea to final piece, in minutes",
  description: "Vima: one AI studio, every model, zero searching. Director brains GPT-6.3 Astra, Claude Opus 5.6 and Gemini 4 Neon route your shot to the best engine. Free to start, judge-scored.",
  keywords: ["AI video generator","GPT-6.3 Astra","Claude Opus 5.6","Gemini 4 Neon","text to video","image to video","AI director","Vima"],
  metadataBase: new URL("https://vima1.vercel.app"),
  openGraph: { title: "vima: From idea to final piece, in minutes", description: "One prompt. Every engine. Vima routes your shot to the best model and judge-scores the result.", url: "https://vima1.vercel.app", siteName: "vima", type: "website", images: [{ url: "/hero/astronaut.jpg", width: 1000, height: 1500, alt: "vima" }] },
  twitter: { card: "summary_large_image", title: "vima: From idea to final piece, in minutes", description: "One prompt. Every engine. Free to start, judge-scored.", images: ["/hero/astronaut.jpg"] },
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "vima" },
};
export const viewport = { themeColor: "#07060b", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
