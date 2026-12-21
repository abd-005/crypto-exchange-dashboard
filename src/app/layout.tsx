import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";
import { DisplayProvider } from "@/components/DisplayProvider";
import QueryProvider from "@/components/QueryProvider";
import ToastProvider from "@/components/ToastProvider";
import OfflineBanner from "@/components/OfflineBanner";

export const metadata: Metadata = {
  title: "Nexa Exchange | Crypto Dashboard",
  description: "Live crypto markets and portfolio dashboard.",
};

// Runs before first paint so theme, layout and fiat never flash.
const bootstrapScript = `try{
  var t=localStorage.getItem("theme");if(t)document.documentElement.dataset.theme=t;
  var l=localStorage.getItem("layout");if(!/^(compact|comfortable|wide|focus)$/.test(l||""))l="comfortable";
  var f=localStorage.getItem("fiat");if(!/^(USD|EUR|GBP|BDT)$/.test(f||""))f="USD";
  document.documentElement.dataset.layout=l;document.documentElement.dataset.fiat=f;
  document.documentElement.dataset.sidebar=(l==="compact"||l==="focus")?"rail":(localStorage.getItem("sidebar")||(innerWidth<1440?"rail":"full"));
}catch(e){}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-theme="dark" data-layout="comfortable" data-fiat="USD" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: bootstrapScript }} /></head>
      <body className="font-sans antialiased">
        <QueryProvider>
          <DisplayProvider>
            <OfflineBanner />
            {children}
            <ToastProvider />
          </DisplayProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
