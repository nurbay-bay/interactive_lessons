import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // reachable from student PCs / phones on the school Wi-Fi
    proxy: { '/api': process.env.BILIMALL_API ?? 'http://127.0.0.1:8000' },
    // allow importing ../docs (lesson prompt, reference lesson) with ?raw
    fs: { allow: [resolve(__dirname, '..')] },
  },
})
