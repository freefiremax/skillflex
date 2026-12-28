import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    // Keep recordings out of Vite's workspace file server, including /@fs/.
    fs: { deny: ['.env', '.env.*', '*.{crt,pem,key}', '**/.git/**', '**/storage/**', '**/.dev.vars*'] },
    // The API and signed playback share one
    // origin. Video recording needs a secure context, and same-origin keeps
    // localhost qualifying as one without any TLS setup.
    proxy: {
      '/api': { target: 'http://localhost:4000', changeOrigin: true },
    },
  },
})
