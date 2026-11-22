import type { Metadata } from "next";
import Analytics from "@/components/Analytics";
import GoogleAnalytics from "@/components/GoogleAnalytics";
import { siteBrand } from "@/lib/server/brand";
import { missingPartScript } from "@/lib/missing-part";
import { GeistMono } from "geist/font/mono";
import { pixelFont, textFont } from "@/app/design-system/fonts";
import { TooltipProvider } from "@/components/ui/tooltip";
import AppToaster from "@/components/AppToaster";
import { cn } from "@/lib/utils";
import { translatedDomScript } from "@/lib/translated-dom";
import "./globals.css";

// The site's own name (a deployment's brand) in the browser tab, after each page's own title, read when the page is served.
export function generateMetadata(): Metadata {
  return {
    metadataBase: new URL(process.env.SPHR_PUBLIC_URL || "http://localhost:3002"),
    title: { default: siteBrand(), template: `%s · ${siteBrand()}` },
    description: "Walk through 3D scans, 360 photos and splats of real places in your browser, take guided tours and scavenger hunts in them, or host your own."
  };
}

/**
 * Tells a page framing this one (mused.com's tours) that it arrived, before anything heavy loads. A frame that
 * never says so was stopped on the way (a school's web filter, say), and that page can fall back to another tour.
 */
const arrivedScript = `try{if(parent!==window)parent.postMessage({type:"spacery:page",page:location.pathname},"*")}catch(x){}`;

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={cn(textFont.variable, GeistMono.variable, pixelFont.variable)} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: arrivedScript }} />
        <script dangerouslySetInnerHTML={{ __html: missingPartScript(process.env.NEXT_PUBLIC_SPHR_ANALYTICS === "1") }} />
        <script dangerouslySetInnerHTML={{ __html: translatedDomScript(process.env.NEXT_PUBLIC_SPHR_ANALYTICS === "1") }} />
      </head>
      <body className="font-sans">
        <TooltipProvider delayDuration={250} skipDelayDuration={400}>{children}</TooltipProvider>
        <AppToaster />
        <GoogleAnalytics /><Analytics />
      </body>
    </html>
  );
}
