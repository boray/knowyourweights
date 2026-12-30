import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

// Render keeps serving files from earlier deploys, so hidden pages have to be overwritten, not just left out.
// To bring a page back, remove it from this list, then uncomment its entry below and its links in the HTML files.
const HIDDEN_PAGES = ["models.html", "tools.html"];

const hidePages: Plugin = {
  name: "hide-pages",
  apply: "build",
  generateBundle() {
    for (const fileName of HIDDEN_PAGES) {
      this.emitFile({
        type: "asset",
        fileName,
        source:
          '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Page not found</title></head><body><p>Page not found. <a href="./">Go to the homepage</a>.</p></body></html>\n',
      });
    }
    // Scripts of the hidden pages on the live site.
    for (const fileName of ["assets/models-BDPy4AQx.js", "assets/verify-CFYC5XY-.js"]) {
      this.emitFile({ type: "asset", fileName, source: "export {};\n" });
    }
  },
};

// Plain multi-page site: one HTML file per tab, TypeScript only where a page needs it.
export default defineConfig({
  base: "./",
  plugins: [hidePages],
  // Local development uses a backend on this computer (see website-backend/README.md).
  server: { proxy: { "/v1": "http://127.0.0.1:8081" } },
  build: {
    // The site's security policy allows only files, not data: URLs inside the CSS. The small WebAssembly file
    // goes inside its script instead, because the policy allows requests only to our API.
    assetsInlineLimit: (path) => path.endsWith(".wasm"),
    rollupOptions: {
      input: {
        home: resolve(import.meta.dirname, "index.html"),
        verify: resolve(import.meta.dirname, "verify.html"),
        // Hidden for now: these pages are not built, and hidePages blanks the old copies. Their links in index.html are commented out too.
        // models: resolve(import.meta.dirname, "models.html"),
        // tools: resolve(import.meta.dirname, "tools.html"),
      },
    },
  },
});
