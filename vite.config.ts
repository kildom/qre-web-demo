import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        index: resolve(projectRoot, 'index.html'),
        frame: resolve(projectRoot, 'src/frame.ts'),
        worker: resolve(projectRoot, 'src/worker.ts'),
      },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === 'frame' || chunk.name === 'worker'
            ? '[name].js'
            : 'assets/[name]-[hash].js',
      },
    },
  },
});
