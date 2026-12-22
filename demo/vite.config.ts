import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({ base: "./", plugins: [react()] }); // Relative links, so the page works in any folder (GitHub Pages uses /Paisa-X/).
