import { MessageRpc } from '../rpc/messageRpc.ts';
import { sandboxWorkerClientRpcSchemas, sandboxWorkerRpcSchemas } from './sandboxWorkerRpcSchema.ts';

declare const __QRE_WORKER_SOURCE__: string;

let workerRpc: MessageRpc | undefined;
let showHTMLHandler: ((htmlFragment: string) => Promise<void>) | undefined;

export async function run(code: string, onShowHTML: (htmlFragment: string) => Promise<void>): Promise<void> {
  showHTMLHandler = onShowHTML;
  const args = sandboxWorkerRpcSchemas.run.args.parse([code]);
  const result = await getRpc().call('run', ...args);
  sandboxWorkerRpcSchemas.run.result.parse(result);
}

function createWorkerFromString(sourceCode: string): string {
  const classicWrapper = `
    (function() {
      globalThis.__QRE_RUN_AS_SCRIPT__ = function(code, args) {
        let f = new Function(...Object.keys(args), code);
        return f(...Object.values(args));
      };
      let blobUrl = URL.createObjectURL(new Blob([${JSON.stringify(sourceCode)}], { type: 'text/javascript' }));
      import(blobUrl)
        .catch((error) => {
          const message = error instanceof Error ? error.message : String(error);
          globalThis.postMessage({ type: 'qre-worker-bootstrap-error', message });
        })
        .finally(() => { URL.revokeObjectURL(blobUrl); });
    })();
  `;
  return URL.createObjectURL(new Blob([classicWrapper], { type: 'text/javascript' }));
}

function getRpc(): MessageRpc {
  if (workerRpc) {
    return workerRpc;
  }

  if (typeof __QRE_WORKER_SOURCE__ !== 'string') {
    throw new Error('The standalone sandbox worker source is not available.');
  }
  const bootstrapWorkerUrl = createWorkerFromString(__QRE_WORKER_SOURCE__);

  let worker: Worker;
  try {
    worker = new Worker(bootstrapWorkerUrl, { type: 'classic', name: 'QRE Sandboxed Worker' });
  } catch (error) {
    URL.revokeObjectURL(bootstrapWorkerUrl);
    throw error;
  }

  const rpc = new MessageRpc((message) => worker.postMessage(message));
  rpc.registerFunction('showHTML', async (...args: unknown[]) => {
    const [htmlFragment] = sandboxWorkerClientRpcSchemas.showHTML.args.parse(args);
    if (!showHTMLHandler) {
      throw new Error('The sandbox frame has not provided a console output handler.');
    }
    const result = await showHTMLHandler(htmlFragment);
    sandboxWorkerClientRpcSchemas.showHTML.result.parse(result);
  });
  let bootstrapUrlRevoked = false;
  const revokeBootstrapUrl = () => {
    if (!bootstrapUrlRevoked) {
      bootstrapUrlRevoked = true;
      URL.revokeObjectURL(bootstrapWorkerUrl);
    }
  };

  worker.addEventListener('message', (event: MessageEvent<unknown>) => {
    const bootstrapError = getBootstrapError(event.data);
    if (bootstrapError !== undefined) {
      revokeBootstrapUrl();
      rpc.dispose(new Error(`Worker failed to initialize: ${bootstrapError}`));
      return;
    }

    if (isRpcInitMessage(event.data)) {
      revokeBootstrapUrl();
    }
    rpc.message(event.data);
  });
  worker.addEventListener('error', (event: ErrorEvent) => {
    revokeBootstrapUrl();
    rpc.dispose(new Error(event.message || 'Worker encountered an error.'));
  });
  worker.addEventListener('messageerror', () => {
    revokeBootstrapUrl();
    rpc.dispose(new Error('Unable to deserialize a message from the worker.'));
  });
  workerRpc = rpc;
  rpc.init([]);
  return rpc;
}

function getBootstrapError(message: unknown): string | undefined {
  if (
    typeof message === 'object'
    && message !== null
    && 'type' in message
    && message.type === 'qre-worker-bootstrap-error'
    && 'message' in message
    && typeof message.message === 'string'
  ) {
    return message.message;
  }
  return undefined;
}

function isRpcInitMessage(message: unknown): boolean {
  return (
    typeof message === 'object'
    && message !== null
    && 'protocol' in message
    && message.protocol === 'qre-rpc'
    && 'type' in message
    && message.type === 'init'
  );
}
