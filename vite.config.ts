import { resolve } from "node:path";
import { defineConfig } from "vite";

// Plain multi-page site: one HTML file per tab, TypeScript only where a page needs it.
export default defineConfig({
  base: "./",
  build: {
    rollupOptions: {
      input: {
        home: resolve(import.meta.dirname, "index.html"),
        verify: resolve(import.meta.dirname, "verify.html"),
        // Hidden for now: without this entry the page is not built or served. Its links in the HTML files are commented out too.
        // models: resolve(import.meta.dirname, "models.html"),
        tools: resolve(import.meta.dirname, "tools.html"),
      },
    },
  },
});
