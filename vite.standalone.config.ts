import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

export default defineConfig({
  base: '/gravity_guardian/',
  plugins: [react(), tailwind()],
  build: {
    outDir: 'dist/standalone',
  },
});
