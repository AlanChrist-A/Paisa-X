// WHAT: the settings of Vite, the tool that turns our TypeScript into files a browser can run.
// SAFE TO CHANGE: rarely needed.
import react from "@vitejs/plugin-react"; // Teaches Vite to read React code (.tsx).
import { defineConfig } from "vite"; // Checks these settings for typing mistakes.

// One page, built two ways: `npm run build` runs alone in a browser (GitHub Pages), `npm run build:control` talks to the real system.
export default defineConfig(({ mode }) => ({ // mode = the word after --mode in the command.
  base: "./", // Relative links, so the page works in any folder (GitHub Pages uses /Paisa-X/).
  plugins: [react()], // Switch React on.
  build: mode === "control" ? { outDir: "dist-control" } : {}, // The two versions go into two folders (dist is the normal one).
}));
