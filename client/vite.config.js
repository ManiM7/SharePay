import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The proxy forwards every /api request from the React dev server (port 5173)
// to the Express backend (port 5000), so the frontend can simply call "/api/...".
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:5000',
    },
  },
});
