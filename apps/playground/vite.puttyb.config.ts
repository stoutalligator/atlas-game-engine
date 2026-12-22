import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Putty on its own, any kind of hole in any weather (puttyb.html → dist-puttyb/index.html).
export default defineConfig({
  base: "./",
  publicDir: false,
  plugins: [
    {
      name: "putty-page",
      generateBundle: {
        order: "post",
        handler(_, bundle) {
          const page = bundle["puttyb.html"];
          if (page) page.fileName = "index.html";
        },
      },
    },
    react(),
  ],
  build: {
    outDir: "dist-puttyb",
    emptyOutDir: true,
    rollupOptions: { input: resolve(__dirname, "puttyb.html") },
  },
});
