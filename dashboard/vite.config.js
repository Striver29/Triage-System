import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// In dev, the React app runs on Vite's server and proxies /api/* to the
// FastAPI triage backend so there are no CORS / port issues.
// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:8077',
    },
  },
})
