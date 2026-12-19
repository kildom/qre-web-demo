import { MessageRpc } from '../rpc/messageRpc.ts';
import { registerBlobUrlFileName } from '../runner/blobUrlFileName.ts';
import { clearOutput, showHTML } from './sandboxOutput.ts';
import { sandboxWorkerClientRpcSchemas, sandboxWorkerRpcSchemas } from './sandboxWorkerRpcSchema.ts';

declare const __QRE_WORKER_SOURCE__: string;

let workerRpc: MessageRpc | undefined;
let worker: Worker | undefined;
let bootstrapWorkerUrl: string | undefined;
let workerTerminated = false;

export async function run(code: string, fileName: string): Promise<void> {
  if (workerTerminated) {
    throw new Error('Sandbox worker was terminated; reload the sandbox before running code.');
  }
  const args = sandboxWorkerRpcSchemas.run.args.parse([code, fileName]);
  const result = await getRpc().call('run', ...args);
  sandboxWorkerRpcSchemas.run.result.parse(result);
}

export function terminateWorker(): void {
  workerTerminated = true;
  const currentRpc = workerRpc;
  const currentWorker = worker;
  workerRpc = undefined;
  worker = undefined;
  currentRpc?.dispose(new Error('Sandbox worker was terminated.'));
  currentWorker?.terminate();
}

function createWorkerFromString(sourceCode: string): string {
  const classicWrapper = `
    (function() {
      globalThis.__QRE_RUN_AS_SCRIPT__ = function(code, args) {
        const functionSource = '(function(' + Object.keys(args).join(',') + '){' + code + '\\n})';
        const script = (0, eval)(functionSource);
        return script(...Object.values(args));
      };
      let blobUrl = URL.createObjectURL(new Blob([${JSON.stringify(sourceCode)}], { type: 'text/javascript' }));
      globalThis.__QRE_WORKER_SOURCE_URL__ = blobUrl;
      import(blobUrl)
        .catch((error) => { console.error('Failed to initialize the sandbox worker.', error); })
        .finally(() => { URL.revokeObjectURL(blobUrl); });
    })();
  `;
  const bootstrapUrl = URL.createObjectURL(new Blob([classicWrapper], { type: 'text/javascript' }));
  registerBlobUrlFileName(bootstrapUrl, '[internal]/sandboxWorker-bootstrap.js');
  return bootstrapUrl;
}

function getRpc(): MessageRpc {
  if (workerTerminated) {
    throw new Error('Sandbox worker was terminated; reload the sandbox before running code.');
  }
  if (workerRpc) {
    return workerRpc;
  }

  if (typeof __QRE_WORKER_SOURCE__ !== 'string') {
    throw new Error('The standalone sandbox worker source is not available.');
  }

  bootstrapWorkerUrl ??= createWorkerFromString(__QRE_WORKER_SOURCE__);

  const nextWorker = new Worker(bootstrapWorkerUrl, { type: 'classic', name: 'QRE Sandboxed Worker' });

  const rpc = new MessageRpc((message) => nextWorker.postMessage(message));
  rpc.registerFunction('showHTML', (...args: unknown[]) => {
    const [htmlFragment] = sandboxWorkerClientRpcSchemas.showHTML.args.parse(args);
    return showHTML(htmlFragment);
  });
  rpc.registerFunction('clearOutput', (...args: unknown[]) => {
    sandboxWorkerClientRpcSchemas.clearOutput.args.parse(args);
    return Promise.resolve(clearOutput());
  });
  nextWorker.addEventListener('message', (event: MessageEvent<unknown>) => {
    rpc.message(event.data);
  });
  nextWorker.addEventListener('error', (event: ErrorEvent) => {
    rpc.dispose(new Error(event.message || 'Worker encountered an error.'));
  });
  nextWorker.addEventListener('messageerror', () => {
    rpc.dispose(new Error('Unable to deserialize a message from the worker.'));
  });
  worker = nextWorker;
  workerRpc = rpc;
  rpc.init(['showHTML', 'clearOutput']);
  return rpc;
}
