import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { build, defineConfig, type Plugin } from 'vite';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));

const minify = false;

export default defineConfig({
  plugins: [react(), sandboxFramePlugin()],
  build: {
    rollupOptions: {
      input: {
        index: resolve(projectRoot, 'index.html'),
        worker: resolve(projectRoot, 'src/worker.ts'),
      },
      output: {
        minify,
        entryFileNames: (chunk) =>
          chunk.name === 'worker' ? '[name].js' : 'assets/[name]-[hash].js',
      },
    },
  },
});

function sandboxFramePlugin(): Plugin {
  let command: 'build' | 'serve' = 'serve';
  let framePath = '/frame.html';
  let workerPath = '/worker.js';
  let frameHtmlPromise: Promise<string> | undefined;
  let workerSourcePromise: Promise<string> | undefined;

  return {
    name: 'qre-sandbox-frame',
    configResolved(config) {
      command = config.command;
      const baseUrl = new URL(config.base, 'http://vite/');
      framePath = new URL('frame.html', baseUrl).pathname;
      workerPath = new URL('worker.js', baseUrl).pathname;
    },
    configureServer(server) {
      server.watcher.on('change', (filePath) => {
        if (
          filePath.startsWith(resolve(projectRoot, 'src'))
          || filePath === resolve(projectRoot, 'frame.html')
        ) {
          frameHtmlPromise = undefined;
          workerSourcePromise = undefined;
        }
      });

      server.middlewares.use((request, response, next) => {
        const requestPath = new URL(request.url ?? '/', 'http://vite/').pathname;
        if (requestPath !== framePath && requestPath !== workerPath) {
          next();
          return;
        }

        const isFrame = requestPath === framePath;
        if (isFrame && !frameHtmlPromise) {
          const currentBuild = getWorkerSource().then(buildStandaloneFrame);
          frameHtmlPromise = currentBuild;
          void currentBuild.catch(() => {
            if (frameHtmlPromise === currentBuild) frameHtmlPromise = undefined;
          });
        }
        if (!isFrame && !workerSourcePromise) getWorkerSource();

        const output = isFrame ? frameHtmlPromise : workerSourcePromise;
        if (!output) {
          next(new Error('Standalone sandbox output was not initialized.'));
          return;
        }

        void output
          .then((content) => {
            response.statusCode = 200;
            response.setHeader(
              'Content-Type',
              isFrame ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8',
            );
            response.setHeader('Cache-Control', 'no-store');
            response.end(content);
          })
          .catch((error: unknown) => {
            next(error instanceof Error ? error : new Error(String(error)));
          });
      });
    },
    closeBundle() {
      if (command === 'build') {
        return writeStandaloneAssets();
      }
    },
  };

  function getWorkerSource(): Promise<string> {
    if (!workerSourcePromise) {
      const currentBuild = buildStandaloneWorker();
      workerSourcePromise = currentBuild;
      void currentBuild.catch(() => {
        if (workerSourcePromise === currentBuild) workerSourcePromise = undefined;
      });
    }
    return workerSourcePromise;
  }
}

async function buildStandaloneWorker(): Promise<string> {
  const result = await build({
    configFile: false,
    root: projectRoot,
    base: './',
    logLevel: 'error',
    publicDir: false,
    build: {
      write: false,
      rollupOptions: {
        input: resolve(projectRoot, 'src/worker.ts'),
        output: {
          minify,
          codeSplitting: false,
          entryFileNames: 'worker.js',
          format: 'es',
        },
      },
    },
  });

  const outputs = (Array.isArray(result) ? result : [result])
    .flatMap((output) => output && 'output' in output ? output.output : []);
  const workerChunk = outputs.find(
    (output) => output.type === 'chunk' && output.isEntry,
  );

  if (!workerChunk || workerChunk.type !== 'chunk') {
    throw new Error('Vite did not produce the standalone worker script.');
  }
  if (workerChunk.imports.length > 0 || workerChunk.dynamicImports.length > 0) {
    throw new Error('The standalone worker script cannot contain external imports.');
  }
  return workerChunk.code;
}

async function buildStandaloneFrame(workerSource: string): Promise<string> {
  const result = await build({
    configFile: false,
    root: projectRoot,
    base: './',
    logLevel: 'error',
    publicDir: false,
    define: {
      __QRE_WORKER_SOURCE__: JSON.stringify(workerSource),
    },
    build: {
      write: false,
      assetsInlineLimit: Number.POSITIVE_INFINITY,
      cssCodeSplit: false,
      rollupOptions: {
        input: resolve(projectRoot, 'frame.html'),
        output: {
          minify,
          codeSplitting: false,
        },
      },
    },
  });

  const outputs = (Array.isArray(result) ? result : [result])
    .flatMap((output) => output && 'output' in output ? output.output : []);
  const htmlAsset = outputs.find(
    (output) => output.type === 'asset' && output.fileName === 'frame.html',
  );
  const scriptChunk = outputs.find(
    (output) => output.type === 'chunk' && output.isEntry,
  );

  if (!htmlAsset || htmlAsset.type !== 'asset' || !scriptChunk || scriptChunk.type !== 'chunk') {
    throw new Error('Vite did not produce the standalone frame HTML and script.');
  }
  if (scriptChunk.imports.length > 0 || scriptChunk.dynamicImports.length > 0) {
    throw new Error('The standalone frame script cannot contain external imports.');
  }

  let html = readOutputAsset(htmlAsset.source);
  const inlineScript = scriptChunk.code.replace(/<\/script/gi, '<\\/script');
  let scriptInlined = false;
  html = html.replace(
    /<script\b([^>]*)\bsrc=(["'])([^"']+)\2([^>]*)>\s*<\/script>/gi,
    (tag, _before: string, _quote: string, source: string) => {
      if (!source.endsWith('.js')) {
        return tag;
      }
      if (scriptInlined) {
        throw new Error('The standalone frame HTML contains multiple script entries.');
      }
      scriptInlined = true;
      return `<script type="module">${inlineScript}</script>`;
    },
  );
  if (!scriptInlined) {
    throw new Error('The standalone frame HTML has no script entry to inline.');
  }

  const stylesheets = outputs.flatMap((output) => {
    if (output.type === 'asset' && output.fileName.endsWith('.css')) {
      return [readOutputAsset(output.source)];
    }
    return [];
  });
  if (stylesheets.length > 0) {
    const inlineCss = stylesheets
      .join('\n\n')
      .replace(/<\/style/gi, '<\\/style');
    let stylesheetInlined = false;
    html = html.replace(/<link\b(?=[^>]*\brel=["']stylesheet["'])[^>]*>/gi, () => {
      if (stylesheetInlined) {
        return '';
      }
      stylesheetInlined = true;
      return `<style>${inlineCss}</style>`;
    });
    if (!stylesheetInlined) {
      throw new Error('The standalone frame HTML has no stylesheet entry to inline.');
    }
  }

  if (/<(?:script|link)\b[^>]*(?:src|href)=["'](?:https?:|\/|\.\/)/i.test(html)) {
    throw new Error('The standalone frame HTML still references external resources.');
  }
  return html;
}

async function writeStandaloneAssets(): Promise<void> {
  const workerSource = await buildStandaloneWorker();
  const html = await buildStandaloneFrame(workerSource);
  const distPath = resolve(projectRoot, 'dist');
  await mkdir(distPath, { recursive: true });
  await writeFile(resolve(distPath, 'worker.js'), workerSource, 'utf8');
  await writeFile(resolve(distPath, 'frame.html'), html, 'utf8');
}

function readOutputAsset(source: string | Uint8Array): string {
  return typeof source === 'string' ? source : new TextDecoder().decode(source);
}
