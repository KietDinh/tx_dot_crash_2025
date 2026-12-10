import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  base: "/txdotcrash2025/",
  build: {
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      output: {
        manualChunks: (id: string) =>
          id.includes("maplibre-gl")
            ? "maplibre"
            : id.includes("@deck.gl") ||
                id.includes("@luma.gl") ||
                id.includes("@math.gl") ||
                id.includes("@loaders.gl")
              ? "deck"
              : undefined,
      },
    },
  },
});
