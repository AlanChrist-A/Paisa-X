import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// One page, built two ways: `npm run build` runs alone in a browser (GitHub Pages), `npm run build:control` talks to the real system.
export default defineConfig(({ mode }) => ({
  base: "./", // Relative links, so the page works in any folder (GitHub Pages uses /Paisa-X/).
  plugins: [react()],
  build: mode === "control" ? { outDir: "dist-control" } : {},
}));
