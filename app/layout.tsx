import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { KeyboardDismiss } from "@/components/keyboard-dismiss";
import { WebViewNotice } from "@/components/pos/webview-notice";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "JayMenu",
  description: "Restaurant menu editor with shared modifier templates and per-item overrides",
};

// Lets the header / bottom tab bar pad around the iPhone notch and home bar.
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-background">
        <TooltipProvider>{children}</TooltipProvider>
        <Toaster position="bottom-center" richColors mobileOffset={{ bottom: 80 }} />
        <WebViewNotice />
        <KeyboardDismiss />
      </body>
    </html>
  );
}
