import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The style B sandbox (puttyb.html → dist-puttyb/index.html). The game's own
// play screen runs unchanged; only its hole drawing is swapped for the 3D one.
export default defineConfig({
  base: "./",
  publicDir: false,
  plugins: [
    {
      name: "putty-style-b",
      enforce: "pre",
      resolveId(source, importer) {
        if (source === "./holeRender.js" && importer?.endsWith("/putty/PuttyPlay.tsx"))
          return resolve(__dirname, "src/putty-b/holeRender.ts");
      },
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
