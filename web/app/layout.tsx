import type { Metadata } from "next";
import { Fraunces, Zen_Maru_Gothic, M_PLUS_Rounded_1c } from "next/font/google";
import "./globals.css";

const fraunces = Fraunces({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
  display: "swap",
  variable: "--font-fraunces",
});

const zenMaru = Zen_Maru_Gothic({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  display: "swap",
  variable: "--font-zenmaru",
});

const mPlusRounded = M_PLUS_Rounded_1c({
  subsets: ["latin"],
  weight: ["400", "500", "700", "800"],
  display: "swap",
  variable: "--font-mplus",
});

export const metadata: Metadata = {
  title: "@FabRichhhhhh . Trading Bot",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${fraunces.variable} ${zenMaru.variable} ${mPlusRounded.variable}`}>
      <body>
        <div className="sky" />
        <div className="sun" />
        {children}
      </body>
    </html>
  );
}
