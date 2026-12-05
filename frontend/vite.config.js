import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 开发态把相对路径 /api 代理到本机 FastAPI（127.0.0.1:13400）；
// 生产/Docker 由 frontend/nginx.conf 把 /api/ 代理到 api:13400。
export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:13400",
        changeOrigin: true,
      },
    },
  },
});
