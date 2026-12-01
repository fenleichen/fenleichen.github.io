import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { siteContent } from './build/site-content.ts'

// A relative base makes the build work from any folder: a user site
// (you.github.io), a repository subpath (you.github.io/repo/), or locally.
// Set BASE_PATH (e.g. BASE_PATH=/repo/) if you prefer absolute asset URLs.
export default defineConfig({
  base: process.env.BASE_PATH || './',
  plugins: [react(), siteContent()],
  build: {
    // the watercolor is already compressed; keep it as a separate cacheable file
    assetsInlineLimit: 4096,
  },
})
