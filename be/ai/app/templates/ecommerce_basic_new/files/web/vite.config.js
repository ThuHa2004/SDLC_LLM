import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Khi chạy dev, mọi request /api được chuyển sang API (mặc định localhost:4000)
export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    proxy: { '/api': process.env.VITE_API_URL || 'http://localhost:4000' },
  },
});
