import localFont from "next/font/local";

/** Silkscreen, the pixel face of the site name. Bundled under its license (fonts/Silkscreen-OFL.txt), so pages request no font service. */
export const pixelFont = localFont({ src: "./fonts/Silkscreen-Regular.woff2", weight: "400", display: "swap", variable: "--font-pixel-face" });

/**
 * Arimo, the text face of spacery.dev, in the two weights the marketing site loads (regular and bold), so the
 * app and the site set type alike. Bundled under its license (fonts/Arimo-OFL.txt). Helvetica fills in for any
 * character outside its Latin set.
 */
export const textFont = localFont({
  src: [
    { path: "./fonts/Arimo-Regular.woff2", weight: "400", style: "normal" },
    { path: "./fonts/Arimo-Bold.woff2", weight: "700", style: "normal" }
  ],
  display: "swap",
  variable: "--font-text-face",
  fallback: ["Helvetica", "Helvetica Neue", "Arial", "sans-serif"]
});
