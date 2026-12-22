import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// GitHub Pages serve em /HinarioDoCandidato/ — base relativa funciona nos dois.
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  build: {
    outDir: "docs",
    emptyOutDir: true,
    // fallback Node do desenho.ts; no navegador o Verovio vem de vendor/
    rollupOptions: { external: ["verovio/wasm"] },
  },
});
