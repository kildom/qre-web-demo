import { MessageRpc } from '../rpc/messageRpc.ts';
import { sandboxRpcSchemas } from './sandboxRpcSchema.ts';

let container: HTMLElement | undefined;
let frameUrl: string | undefined;
let emptyFrameUrl: string | undefined;
let iframe: HTMLIFrameElement | undefined;
let rpc: MessageRpc | undefined;
let messageListener: ((event: MessageEvent<unknown>) => void) | undefined;
let loadListener: (() => void) | undefined;
let initializationPromise: Promise<void> | undefined;
let reloadPromise: Promise<void> | undefined;
let executionsSinceReload = 0;

const MAX_EXECUTIONS_PER_FRAME = 200;

export function initializeSandbox(target: HTMLElement): Promise<void> {
  if (container && container !== target) {
    throw new Error('The sandbox is already initialized in a different element.');
  }
  container = target;

  if (initializationPromise) {
    return initializationPromise;
  }

  const initialization = (async () => {
    if (!frameUrl) {
      frameUrl = await createFrameUrl();
    }
    if (!iframe?.isConnected) {
      createFrame();
    }
  })();
  initializationPromise = initialization;

  void initialization.catch(() => {
    if (initializationPromise === initialization) {
      initializationPromise = undefined;
    }
  });

  return initialization;
}

export function reloadSandbox(): Promise<void> {
  if (reloadPromise) {
    return reloadPromise;
  }
  if (!iframe || !rpc || !frameUrl) {
    return Promise.reject(new Error('Sandbox has not been initialized.'));
  }

  const previousIframe = iframe;
  const previousRpc = rpc;
  const previousMessageListener = messageListener;
  const previousLoadListener = loadListener;
  iframe = undefined;
  rpc = undefined;
  messageListener = undefined;
  loadListener = undefined;

  if (previousMessageListener) {
    window.removeEventListener('message', previousMessageListener);
  }
  if (previousLoadListener) {
    previousIframe.removeEventListener('load', previousLoadListener);
  }
  previousRpc.dispose();

  const reload = (async () => {
    await destroyFrame(previousIframe);
    createFrame();
    executionsSinceReload = 0;
  })();
  reloadPromise = reload;

  return reload.finally(() => {
    if (reloadPromise === reload) {
      reloadPromise = undefined;
    }
  });
}

export async function run(code: string, fileName: string): Promise<void> {
  const args = sandboxRpcSchemas.run.args.parse([code, fileName]);
  if (!rpc) {
    throw new Error('Sandbox has not been initialized.');
  }

  if (executionsSinceReload >= MAX_EXECUTIONS_PER_FRAME) {
    await reloadSandbox();
  }

  if (!rpc) {
    throw new Error('Sandbox has not been initialized.');
  }

  executionsSinceReload++;
  const result = await rpc.call('run', ...args);
  sandboxRpcSchemas.run.result.parse(result);
}

export async function terminateSandbox(): Promise<void> {
  if (!rpc) {
    throw new Error('Sandbox has not been initialized.');
  }

  const args = sandboxRpcSchemas.terminate.args.parse([]);
  const result = await rpc.call('terminate', ...args);
  sandboxRpcSchemas.terminate.result.parse(result);
}

function createFrame(): void {
  if (!container || !frameUrl) {
    throw new Error('Sandbox frame resources are not available.');
  }

  const nextIframe = document.createElement('iframe');
  nextIframe.setAttribute('sandbox', 'allow-scripts');
  nextIframe.title = 'JavaScript sandbox output';
  nextIframe.src = frameUrl;
  nextIframe.style.width = '100%';
  nextIframe.style.height = '100%';
  nextIframe.style.border = '0';

  const nextRpc = new MessageRpc((message) => {
    const targetWindow = nextIframe.contentWindow;
    if (!targetWindow) {
      throw new Error('Sandbox iframe window is unavailable.');
    }
    targetWindow.postMessage(message, '*');
  });
  const onMessage = (event: MessageEvent<unknown>) => {
    if (event.source === nextIframe.contentWindow) {
      nextRpc.message(event.data);
    }
  };
  const onLoad = () => nextRpc.init([]);

  window.addEventListener('message', onMessage);
  nextIframe.addEventListener('load', onLoad, { once: true });
  try {
    container.replaceChildren(nextIframe);
  } catch (error) {
    window.removeEventListener('message', onMessage);
    nextIframe.removeEventListener('load', onLoad);
    nextRpc.dispose();
    nextIframe.remove();
    throw error;
  }

  iframe = nextIframe;
  rpc = nextRpc;
  messageListener = onMessage;
  loadListener = onLoad;
}

async function createFrameUrl(): Promise<string> {
  const html = await fetchText(new URL('frame.html', document.baseURI));
  return URL.createObjectURL(new Blob([html], { type: 'text/html' }));
}

async function destroyFrame(currentIframe: HTMLIFrameElement): Promise<void> {
  if (!currentIframe.isConnected) {
    currentIframe.remove();
    return;
  }

  const emptyDocument = '<!doctype html><html><head><style>html,body{width:100%;height:100%;margin:0;background:#1e1e1e}</style></head><body></body></html>';
  const emptyUrl = emptyFrameUrl ??= URL.createObjectURL(new Blob([emptyDocument], { type: 'text/html' }));
  try {
    await new Promise<void>((resolve) => {
      currentIframe.addEventListener('load', () => resolve(), { once: true });
      currentIframe.src = emptyUrl;
    });
  } finally {
    currentIframe.remove();
  }
}

async function fetchText(url: URL | string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
  }
  return response.text();
}
