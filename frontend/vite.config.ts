import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // The text checks load their dictionaries as a separate chunk.
  worker: { format: 'es' },
  // Only a worker imports this. Vite would find it once a lesson is open, and then
  // reload the page of whoever is typing.
  optimizeDeps: { include: ['cspell-trie-lib'] },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8000',
    },
  },
});
