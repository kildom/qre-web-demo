import { MessageRpc } from '../rpc/messageRpc.ts';
import { sandboxRpcSchemas, type SandboxCodeType } from './sandboxRpcSchema.ts';

let container: HTMLElement | undefined;
let frameUrl: string | undefined;
let iframe: HTMLIFrameElement | undefined;
let rpc: MessageRpc | undefined;
let messageListener: ((event: MessageEvent<unknown>) => void) | undefined;
let loadListener: (() => void) | undefined;
let initializationPromise: Promise<void> | undefined;
let reloadPromise: Promise<void> | undefined;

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
  })();
  reloadPromise = reload;

  return reload.finally(() => {
    if (reloadPromise === reload) {
      reloadPromise = undefined;
    }
  });
}

export async function run(code: string, type: SandboxCodeType): Promise<void> {
  if (!rpc) {
    throw new Error('Sandbox has not been initialized.');
  }

  const args = sandboxRpcSchemas.run.args.parse([code, type]);
  const result = await rpc.call('run', ...args);
  sandboxRpcSchemas.run.result.parse(result);
}

function createFrame(): void {
  if (!container || !frameUrl) {
    throw new Error('Sandbox frame resources are not available.');
  }

  const nextIframe = document.createElement('iframe');
  nextIframe.setAttribute('sandbox', 'allow-scripts');
  nextIframe.title = 'Sandbox experiment';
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
  const stylesheetLinks = Array.from(
    document.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"]'),
  );
  const [frameHtml, frameScript, stylesheets] = await Promise.all([
    fetchText(new URL('frame.html', document.baseURI)),
    fetchText(new URL('frame.js', document.baseURI)),
    Promise.all(stylesheetLinks.map((link) => fetchText(link.href))),
  ]);

  if (!frameHtml.includes('/* JS */') || !frameHtml.includes('/* CSS */')) {
    throw new Error('frame.html must contain both /* JS */ and /* CSS */ placeholders.');
  }

  const css = [
    ...stylesheets,
    ...Array.from(document.querySelectorAll<HTMLStyleElement>('style'), (style) =>
      style.textContent ?? '',
    ),
  ].join('\n\n');
  const html = frameHtml
    .replace('/* JS */', () => frameScript)
    .replace('/* CSS */', () => css);
  return URL.createObjectURL(new Blob([html], { type: 'text/html' }));
}

async function destroyFrame(currentIframe: HTMLIFrameElement): Promise<void> {
  if (!currentIframe.isConnected) {
    currentIframe.remove();
    return;
  }

  const emptyFrameUrl = URL.createObjectURL(new Blob([], { type: 'text/html' }));
  try {
    await new Promise<void>((resolve) => {
      currentIframe.addEventListener('load', () => resolve(), { once: true });
      currentIframe.src = emptyFrameUrl;
    });
  } finally {
    currentIframe.remove();
    URL.revokeObjectURL(emptyFrameUrl);
  }
}

async function fetchText(url: URL | string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
  }
  return response.text();
}
