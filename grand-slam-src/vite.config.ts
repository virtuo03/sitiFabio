import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  server: { host: true },
  build: {
    outDir: '../mini-sites/grand-slam',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1600,
  },
})
