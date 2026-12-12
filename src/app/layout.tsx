import type { Metadata, Viewport } from "next";
import { Bona_Nova, Fraunces, IBM_Plex_Sans_Hebrew } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

const sansHe = IBM_Plex_Sans_Hebrew({
  subsets: ["hebrew", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans-he",
});

const serifHe = Bona_Nova({
  subsets: ["hebrew", "latin"],
  weight: ["400", "700"],
  variable: "--font-serif-he",
});

const logoFont = Fraunces({
  subsets: ["latin"],
  weight: ["600", "700"],
  variable: "--font-logo",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://bookmate-il.vercel.app"),
  title: "BookMate — המדף החכם לקוראים בעברית",
  description:
    "ספריית ספרים אישית עם סריקת ברקוד בחנות, בדיקת זמינות חיה בליבי, מעקב סדרות והמלצות AI מדויקות בעברית — 100% חינם.",
  manifest: "/manifest.json",
  openGraph: {
    title: "BookMate — המדף החכם לקוראים בעברית",
    description:
      "סריקת ברקוד ובדיקת זמינות חיה בליבי, מעקב סדרות, ייבוא מ-Goodreads והמלצות AI אישיות בעברית — 100% חינם.",
    url: "https://bookmate-il.vercel.app",
    siteName: "BookMate",
    locale: "he_IL",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "BookMate — המדף החכם לקוראים בעברית",
    description:
      "סריקת ברקוד בחנות, בדיקת זמינות חיה בליבי והמלצות AI מותאמות אישית בעברית.",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "BookMate",
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  themeColor: "#FAF7F2",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="he"
      dir="rtl"
      className={`${sansHe.variable} ${serifHe.variable} ${logoFont.variable}`}
    >
      <body className="min-h-dvh bg-[#FAF7F2] text-[#231F1D] antialiased selection:bg-[#B85038]/20">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
