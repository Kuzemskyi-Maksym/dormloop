import type { Metadata, Viewport } from "next";
import { Golos_Text, Unbounded } from "next/font/google";
import { cookies } from "next/headers";
import { LangProvider } from "@/lib/i18n";
import "./globals.css";

const display = Unbounded({ subsets: ["latin", "cyrillic"], weight: ["600"], variable: "--font-unbounded" });
const text = Golos_Text({ subsets: ["latin", "cyrillic"], weight: ["400", "600"], variable: "--font-golos" });

export const metadata: Metadata = {
  title: { default: "DormLoop", template: "%s · DormLoop" },
  description: "Черга на пральні машини в гуртожитку за QR-кодом. A QR laundry queue for student dorms.",
  icons: { icon: "/icon.svg", apple: "/icon-180.png" },
  appleWebApp: { capable: true, title: "DormLoop" },
};
export const viewport: Viewport = { themeColor: "#e6edf1", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = (await cookies()).get("lang")?.value === "en" ? "en" : "uk";
  return (
    <html lang={lang} className={`${display.variable} ${text.variable}`}>
      <body>
        <LangProvider initial={lang}>{children}</LangProvider>
      </body>
    </html>
  );
}
