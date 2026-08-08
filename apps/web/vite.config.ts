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
    // Both ports are overridable, because a second worktree running its own
    // studio is a normal Tuesday here and the default pair is already taken by
    // the first one. `STARFRAME_API` must match whatever PORT the api was
    // started with.
    port: Number(process.env.STARFRAME_WEB_PORT ?? 4316),
    // Fail loudly if 4316 is taken rather than silently shifting to 4317. The
    // API only trusts known origins, so a shifted port turns every request into
    // an unexplained 403 — a dead studio is a worse outcome than a dead command.
    strictPort: true,
    // One origin in every host. In dev Vite proxies to the API; in Electron and
    // in the cloud the same Express server serves this bundle directly, so the
    // client never needs to know where the API lives.
    proxy: { '/api': process.env.STARFRAME_API ?? 'http://127.0.0.1:4317' },
  },
  build: { outDir: 'dist', emptyOutDir: true },
})
