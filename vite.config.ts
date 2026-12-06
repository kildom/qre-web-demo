import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { build, defineConfig, type Plugin } from 'vite';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  plugins: [react(), sandboxFramePlugin()],
  build: {
    rollupOptions: {
      input: {
        index: resolve(projectRoot, 'index.html'),
        worker: resolve(projectRoot, 'src/worker.ts'),
      },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === 'worker' ? '[name].js' : 'assets/[name]-[hash].js',
      },
    },
  },
});

function sandboxFramePlugin(): Plugin {
  let command: 'build' | 'serve' = 'serve';
  let framePath = '/frame.js';
  let frameBundlePromise: Promise<string> | undefined;

  return {
    name: 'qre-sandbox-frame',
    configResolved(config) {
      command = config.command;
      framePath = new URL('frame.js', new URL(config.base, 'http://vite/')).pathname;
    },
    configureServer(server) {
      server.watcher.on('change', (filePath) => {
        if (filePath.startsWith(resolve(projectRoot, 'src'))) {
          frameBundlePromise = undefined;
        }
      });

      server.middlewares.use((request, response, next) => {
        const requestPath = new URL(request.url ?? '/', 'http://vite/').pathname;
        if (requestPath !== framePath) {
          next();
          return;
        }

        frameBundlePromise ??= buildStandaloneFrame();
        void frameBundlePromise
          .then((code) => {
            response.statusCode = 200;
            response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
            response.setHeader('Cache-Control', 'no-store');
            response.end(code);
          })
          .catch((error: unknown) => {
            next(error instanceof Error ? error : new Error(String(error)));
          });
      });
    },
    closeBundle() {
      if (command === 'build') {
        return writeStandaloneFrame();
      }
    },
  };
}

async function buildStandaloneFrame(): Promise<string> {
  const result = await build({
    configFile: false,
    root: projectRoot,
    logLevel: 'error',
    publicDir: false,
    build: {
      write: false,
      lib: {
        entry: resolve(projectRoot, 'src/frame.ts'),
        name: 'QRESandboxFrame',
        formats: ['iife'],
        fileName: () => 'frame.js',
      },
      rollupOptions: {
        output: {
          entryFileNames: 'frame.js',
        },
      },
    },
  });

  const outputs = Array.isArray(result) ? result : [result];
  const chunk = outputs
    .flatMap((output) => output && 'output' in output ? output.output : [])
    .find((output) => output.type === 'chunk');
  if (!chunk || chunk.type !== 'chunk') {
    throw new Error('Vite did not produce the standalone frame bundle.');
  }
  return chunk.code;
}

async function writeStandaloneFrame(): Promise<void> {
  await build({
    configFile: false,
    root: projectRoot,
    logLevel: 'error',
    publicDir: false,
    build: {
      outDir: resolve(projectRoot, 'dist'),
      emptyOutDir: false,
      lib: {
        entry: resolve(projectRoot, 'src/frame.ts'),
        name: 'QRESandboxFrame',
        formats: ['iife'],
        fileName: () => 'frame.js',
      },
      rollupOptions: {
        output: {
          entryFileNames: 'frame.js',
        },
      },
    },
  });
}
