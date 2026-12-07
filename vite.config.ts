import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' — чтобы собранный index.html открывался из файла внутри Electron
export default defineConfig({
  plugins: [react()],
  base: './',
  build: { outDir: 'dist', emptyOutDir: true },
  server: { port: 5173 },
});
