import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 4316,
    // One origin in every host. In dev Vite proxies to the API; in Electron and
    // in the cloud the same Express server serves this bundle directly, so the
    // client never needs to know where the API lives.
    proxy: { '/api': 'http://127.0.0.1:4317' },
  },
  build: { outDir: 'dist', emptyOutDir: true },
})
