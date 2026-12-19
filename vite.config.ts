import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { build, defineConfig, type Plugin } from 'vite';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));
const virtualConsoleBrowserRuntime = resolve(
  dirname(fileURLToPath(import.meta.resolve('@steve02081504/virtual-console/browser'))),
  'src/runtime/browser/index.mjs',
);

const minify = true;

export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [react(), sandboxFramePlugin()],
  build: {
    rollupOptions: {
      input: {
        index: resolve(projectRoot, 'index.html'),
      },
      output: {
        minify,
        entryFileNames: 'assets/[name]-[hash].js',
      },
    },
  },
});

function sandboxFramePlugin(): Plugin {
  let command: 'build' | 'serve' = 'serve';
  let framePath = '/frame.html';
  let frameHtmlPromise: Promise<string> | undefined;
  let sandboxWorkerSourcePromise: Promise<string> | undefined;

  return {
    name: 'qre-sandbox-frame',
    configResolved(config) {
      command = config.command;
      const baseUrl = new URL(config.base, 'http://vite/');
      framePath = new URL('frame.html', baseUrl).pathname;
    },
    configureServer(server) {
      server.watcher.on('change', (filePath) => {
        if (
          filePath.startsWith(resolve(projectRoot, 'src'))
          || filePath === resolve(projectRoot, 'frame.html')
        ) {
          frameHtmlPromise = undefined;
          sandboxWorkerSourcePromise = undefined;
        }
      });

      server.middlewares.use((request, response, next) => {
        const requestPath = new URL(request.url ?? '/', 'http://vite/').pathname;
        if (requestPath !== framePath) {
          next();
          return;
        }

        if (!frameHtmlPromise) {
          const currentBuild = getSandboxWorkerSource().then(buildStandaloneFrame);
          frameHtmlPromise = currentBuild;
          void currentBuild.catch(() => {
            if (frameHtmlPromise === currentBuild) frameHtmlPromise = undefined;
          });
        }

        const output = frameHtmlPromise;
        if (!output) {
          next(new Error('Standalone sandbox output was not initialized.'));
          return;
        }

        void output
          .then((content) => {
            response.statusCode = 200;
            response.setHeader('Content-Type', 'text/html; charset=utf-8');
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

  function getSandboxWorkerSource(): Promise<string> {
    if (!sandboxWorkerSourcePromise) {
      const currentBuild = buildStandaloneSandboxWorker();
      sandboxWorkerSourcePromise = currentBuild;
      void currentBuild.catch(() => {
        if (sandboxWorkerSourcePromise === currentBuild) sandboxWorkerSourcePromise = undefined;
      });
    }
    return sandboxWorkerSourcePromise;
  }
}

async function buildStandaloneSandboxWorker(): Promise<string> {
  const result = await build({
    configFile: false,
    root: projectRoot,
    base: './',
    logLevel: 'error',
    publicDir: false,
    resolve: {
      alias: {
        '@steve02081504/virtual-console/browser': virtualConsoleBrowserRuntime,
      },
    },
    build: {
      write: false,
      rollupOptions: {
        input: resolve(projectRoot, 'src/sandbox/sandboxWorker.ts'),
        output: {
          minify,
          codeSplitting: false,
          entryFileNames: 'sandboxWorker.js',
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
    throw new Error('Vite did not produce the standalone sandbox worker script.');
  }
  if (workerChunk.imports.length > 0 || workerChunk.dynamicImports.length > 0) {
    throw new Error('The standalone sandbox worker script cannot contain external imports.');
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
    resolve: {
      alias: {
        '@steve02081504/virtual-console/browser': virtualConsoleBrowserRuntime,
      },
    },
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
  const workerSource = await buildStandaloneSandboxWorker();
  const html = await buildStandaloneFrame(workerSource);
  const distPath = resolve(projectRoot, 'dist');
  await mkdir(distPath, { recursive: true });
  await writeFile(resolve(distPath, 'frame.html'), html, 'utf8');
}

function readOutputAsset(source: string | Uint8Array): string {
  return typeof source === 'string' ? source : new TextDecoder().decode(source);
}
