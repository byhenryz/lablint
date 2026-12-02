import { defineConfig } from "vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: path.resolve(__dirname, "web"),
  base: "./",
  build: {
    outDir: path.resolve(__dirname, "dist-web"),
    emptyOutDir: true,
    target: "es2022",
    sourcemap: false,
  },
  resolve: {
    alias: [
      {
        find: /^.*\/codec-preload(\.js)?$/,
        replacement: path.resolve(__dirname, "src/core/spss/codec-preload.browser.ts"),
      },
      {
        find: "@lablint/engines",
        replacement: path.resolve(__dirname, "src/engines/index.ts"),
      },
      {
        find: "@lablint/extractors",
        replacement: path.resolve(__dirname, "src/extractors/browser.ts"),
      },
      {
        find: "@lablint/samples",
        replacement: path.resolve(__dirname, "src/samples/index.ts"),
      },
    ],
  },
  optimizeDeps: {
    exclude: ["pdfjs-dist"],
  },
});
