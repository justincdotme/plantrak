import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  build: {
    // MapLibre and deck.gl are needed for first paint, so splitting them out would not shrink
    // what the page loads.
    chunkSizeWarningLimit: 3000,
  },
  resolve: {
    alias: {
      '@config': path.resolve(import.meta.dirname, '..', 'config'),
    },
  },
  server: {
    fs: {
      allow: [path.resolve(import.meta.dirname, '..')],
    },
  },
  test: {
    include: ['test/**/*.test.ts'],
  },
});
