import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import dts from "vite-plugin-dts";

/**
 * Shared code that isn't a component, by the game it belongs to. Without this, whatever two entries
 * share lands in one file, and a page with one game loads the data of all of them. No file that
 * uses React may be named here: the server entries load these too.
 */
const SHARED: [string, RegExp][] = [
  ["seafarer-packs", /\/games\/seafarer\/packs\//],
  ["box-plot-art", /\/games\/box-plot\/(art\/|(library|logic)\.ts)/],
  ["cube-rush-rules", /\/games\/cube-rush\/(library|logic)\.ts/],
  ["risk-pool-rules", /\/games\/risk-pool\/logic\.ts/],
  [
    "putty-holes",
    /\/games\/putty\/(hole|rocks|physics|items|day|layout|themes|assist|sizes|schedule)\.ts/,
  ],
  ["wordweb-rules", /\/games\/wordweb\/(pipeline|validate|logic|grid|construct)\.ts/],
  ["black-swan-rules", /\/games\/black-swan\/logic\.ts/],
  ["core", /\/src\/(catalog|packs|core\/(daily|rng|share|storage))\.ts/],
];

export default defineConfig({
  plugins: [
    react(),
    dts({
      include: ["src"],
      exclude: ["src/**/__tests__/**"],
      outDir: "dist",
    }),
  ],
  build: {
    lib: {
      entry: {
        index: resolve(__dirname, "src/index.ts"),
        catalog: resolve(__dirname, "src/catalog-entry.ts"),
        server: resolve(__dirname, "src/server-entry.ts"),
        db: resolve(__dirname, "src/db-entry.ts"),
      },
      formats: ["es", "cjs"],
      fileName: (format, entry) => `${entry}.${format === "es" ? "js" : "cjs"}`,
      cssFileName: "styles",
    },
    rollupOptions: {
      external: [
        "react",
        "react/jsx-runtime",
        "react-dom",
        // The db entry runs on a server with Postgres: its drivers are the host's to install.
        "pg",
        /^@prisma\//,
        /^node:/,
      ],
      output: {
        manualChunks: (id) => SHARED.find(([, files]) => files.test(id))?.[0],
        // The main entry is all client components; the catalog and server
        // entries stay server-safe.
        banner: (chunk) => (chunk.isEntry && chunk.name === "index" ? '"use client";' : ""),
      },
    },
  },
});
