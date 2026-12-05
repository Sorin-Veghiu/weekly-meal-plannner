/// <reference types="vitest" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { fileURLToPath } from "node:url";

const seed = fileURLToPath(new URL("../shared/seed", import.meta.url));
const shared = fileURLToPath(new URL("../shared", import.meta.url));

// Relative base so the same build works at "/" (Cloudflare) and "/weekly-meal-planner/" (GitHub Pages).
// Shown in Settings so it is always clear which build a device is running. Cloudflare's builder provides the commit.
const version = (process.env.WORKERS_CI_COMMIT_SHA ?? process.env.GITHUB_SHA ?? "").slice(0, 7) || `dev ${new Date().toISOString().slice(0, 16).replace("T", " ")}`;

export default defineConfig({
  base: "./",
  define: { __APP_VERSION__: JSON.stringify(version) },
  resolve: { alias: { "@seed": seed, "@shared": shared } },
  server: { fs: { allow: [".", seed, shared] }, proxy: { "/api": "http://localhost:8787" } },
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      // our own service worker (src/sw.ts): offline caching plus notifications
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",
      includeAssets: ["icons/apple-touch-icon.png", "icons/favicon.svg"],
      manifest: {
        name: "Weekly Meal Planner",
        short_name: "Meal Planner",
        description: "Plan your week of dinners and cook them step by step.",
        lang: "ro",
        start_url: "./",
        scope: "./",
        display: "standalone",
        orientation: "portrait",
        background_color: "#ffffff",
        theme_color: "#1e6b45",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icons/icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
        ]
      },
      injectManifest: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"]
      }
    })
  ],
  test: { environment: "node", include: ["tests/**/*.test.ts"] }
});
