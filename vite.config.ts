import { defineConfig } from 'vite'
export default defineConfig({
  base: './',
  build: { target: ['chrome105', 'safari16'], chunkSizeWarningLimit: 720 },
})
