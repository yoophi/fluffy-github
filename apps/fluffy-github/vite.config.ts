import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  // The Agentic Workbench server only accepts dev windows from ports it knows; box.md also uses this one.
  server: { host: "localhost", port: 1430, strictPort: true },
});
