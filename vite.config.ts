import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// base './' => der Build in dist/ funktioniert unter jedem Pfad eines statischen Webservers.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
