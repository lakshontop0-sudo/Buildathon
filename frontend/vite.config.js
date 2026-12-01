import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The backend (Fastify, :4000) does not enable CORS, and should not have to:
// in development the frontend proxies /api to it, so every request is
// same-origin. In production the same shape is achieved by serving the built
// frontend behind the same host or a reverse proxy.
export default defineConfig({
  plugins: [react()],
  build: {
    // Charts are only on three screens; keeping them out of the entry chunk
    // means the landing page and login do not pay for recharts.
    rollupOptions: {
      output: {
        manualChunks: {
          react: ["react", "react-dom", "react-router-dom"],
          charts: ["recharts"],
        },
      },
    },
  },
  // The same proxy for `vite preview`, so the built bundle can be served and
  // demoed without running the dev server (or configuring CORS).
  preview: {
    port: 4173,
    proxy: {
      "/api": { target: process.env.VITE_PROXY_TARGET || "http://localhost:4000", changeOrigin: true },
      "/health": { target: process.env.VITE_PROXY_TARGET || "http://localhost:4000", changeOrigin: true },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": { target: process.env.VITE_PROXY_TARGET || "http://localhost:4000", changeOrigin: true },
      "/health": { target: process.env.VITE_PROXY_TARGET || "http://localhost:4000", changeOrigin: true },
    },
  },
});
