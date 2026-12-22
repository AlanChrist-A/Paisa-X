import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Two pages: the public recording (npm run build) and the live Control Room (npm run build:control).
export default defineConfig(({ mode }) => ({
  base: "./", // Relative links, so the page works in any folder (GitHub Pages uses /Paisa-X/).
  plugins: [react()],
  build: mode === "control" ? { outDir: "dist-control", rollupOptions: { input: "control.html" } } : {},
}));
