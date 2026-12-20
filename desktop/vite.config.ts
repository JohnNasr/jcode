import { defineConfig } from "vite";

// No React plugin: Vite's built-in JSX (automatic runtime) keeps the dev page free of
// inline scripts, so the strict CSP in index.html holds in dev too. (No fast refresh.)
export default defineConfig({
  base: "./",
  server: { port: 5199, strictPort: true },
  // Inline nothing: the CSP allows fonts and images from files, not data: URLs.
  build: { outDir: "dist", emptyOutDir: true, assetsInlineLimit: 0 },
});
