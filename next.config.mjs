import { realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Mounted local captures and the application must share Turbopack's filesystem root.
const projectRoot = path.dirname(fileURLToPath(import.meta.url));
let turbopackRoot = projectRoot;
try {
  const captureRoot = realpathSync(path.join(projectRoot, "public/datasets/matterport"));
  while (path.relative(turbopackRoot, captureRoot).split(path.sep)[0] === "..") {
    turbopackRoot = path.dirname(turbopackRoot);
  }
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

// The app server serves the interface; Cloud Storage/CDN serves capture data directly.
// A clean checkout uses local assets; each deployment supplies its own origins.
const assetBase = (process.env.SPHR_ASSET_BASE_URL || process.env.NEXT_PUBLIC_SPHR_ASSET_BASE_URL
  || "").replace(/\/$/, "");

/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: process.env.SPHR_BUILD_DIR || ".next",
  turbopack: { root: turbopackRoot },
  output: process.env.SPHR_STANDALONE === "1" ? "standalone" : undefined,
  ...(process.env.SPHR_BUILD_CPUS ? { experimental: { cpus: Number(process.env.SPHR_BUILD_CPUS) } } : {}),
  // The Draco decoder reads the capture meshes agents place things against; keep its
  // wasm module out of the server bundle.
  serverExternalPackages: ["draco3dgltf"],
  outputFileTracingIncludes: { "/api/account/tours/**": ["./node_modules/draco3dgltf/draco_decoder_gltf.wasm"] },
  reactStrictMode: true,
  devIndicators: false,
  // proxy.ts sees requests as they came, with the router's own headers and `_rsc`, so it never lets a CDN keep a
  // navigation payload under a page's address.
  skipProxyUrlNormalize: true,
  allowedDevOrigins: ["local-origin.dev", "*.local-origin.dev"],
  async headers() {
    const privatePage = [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "same-origin" }
    ];
    // An agent's OAuth consent page is never framed, so no other site can dress up a click on Allow.
    const consentPage = [...privatePage, { key: "Content-Security-Policy", value: "frame-ancestors 'none'" }];
    return [{ source: "/admin/:path*", headers: privatePage }, { source: "/account/:path*", headers: privatePage },
      { source: "/account", headers: privatePage }, { source: "/oauth/authorize", headers: consentPage }];
  },
  env: {
    SPHR_ASSET_BASE_URL: assetBase,
    NEXT_PUBLIC_SPHR_ASSET_BASE_URL: assetBase,
    SPHR_CATALOG_URL: process.env.SPHR_CATALOG_URL || (assetBase ? `${assetBase}/datasets/matterport/index.json` : ""),
    SPHR_PUBLIC_URL: process.env.SPHR_PUBLIC_URL || "http://localhost:3002"
  }
};

export default nextConfig;
