import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Builds the Putty sandbox on its own (putty.html → dist-putty/index.html), for
// testing on a phone before Putty joins the engine and the site.
export default defineConfig({
  base: "./",
  // The playground's public files (Seafarer review packs) don't belong in this build.
  publicDir: false,
  plugins: [
    react(),
    {
      name: "putty-index",
      enforce: "post",
      generateBundle(_, bundle) {
        const page = bundle["putty.html"];
        if (page) page.fileName = "index.html";
      },
    },
  ],
  build: {
    outDir: "dist-putty",
    emptyOutDir: true,
    rollupOptions: { input: resolve(__dirname, "putty.html") },
  },
});
