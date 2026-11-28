/** Aperçu de l'interface dans un navigateur (sans Electron) : flux DÉMO local. Usage : npm run preview:web */
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  root: resolve('src/renderer'),
  resolve: { alias: { '@core': resolve('src/core'), '@renderer': resolve('src/renderer/src') } },
  plugins: [react(), tailwindcss()],
  server: { port: 5173, strictPort: true },
});
