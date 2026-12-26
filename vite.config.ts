import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

// Render keeps serving files from earlier deploys, so the hidden Models page has to be overwritten, not just left out.
// To bring the page back, remove this plugin and uncomment the "models" entry below and the links in the HTML files.
const hideModels: Plugin = {
  name: "hide-models",
  apply: "build",
  generateBundle() {
    this.emitFile({
      type: "asset",
      fileName: "models.html",
      source:
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Page not found</title></head><body><p>Page not found. <a href="./">Go to the homepage</a>.</p></body></html>\n',
    });
    this.emitFile({ type: "asset", fileName: "assets/models-BDPy4AQx.js", source: "export {};\n" });
  },
};

// Plain multi-page site: one HTML file per tab, TypeScript only where a page needs it.
export default defineConfig({
  base: "./",
  plugins: [hideModels],
  build: {
    rollupOptions: {
      input: {
        home: resolve(import.meta.dirname, "index.html"),
        verify: resolve(import.meta.dirname, "verify.html"),
        // Hidden for now: the page is not built, and hideModels blanks the old copy. Its links in the HTML files are commented out too.
        // models: resolve(import.meta.dirname, "models.html"),
        tools: resolve(import.meta.dirname, "tools.html"),
      },
    },
  },
});
