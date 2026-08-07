import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  server: {
    // Overridable because this repo is worked on in several git worktrees at
    // once, and hardcoded ports mean the second one to start silently fails or,
    // worse, proxies its API calls to the first one's database.
    port: Number(process.env.WEB_PORT ?? 4316),
    // One origin in every host. In dev Vite proxies to the API; in Electron and
    // in the cloud the same Express server serves this bundle directly, so the
    // client never needs to know where the API lives.
    proxy: { "/api": `http://127.0.0.1:${process.env.API_PORT ?? 4317}` },
  },
  build: { outDir: 'dist', emptyOutDir: true },
})
