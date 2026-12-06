import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@blueprintjs/core/lib/css/blueprint.css';
import './styles.css';
import App from './App.tsx';

const rootElement = document.getElementById('app-root');

if (!rootElement) {
  throw new Error('Could not find the app root element.');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);


async function fetchText(url: URL | string): Promise<string> {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
  }

  return response.text();
}

async function initializeSandboxFrame(): Promise<void> {
  const stylesheetLinks = Array.from(
    document.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"]'),
  );
  const frameScriptUrl = new URL(
    import.meta.env.DEV ? 'src/frame.ts' : 'frame.js',
    document.baseURI,
  );

  const [frameHtml, frameScript, stylesheets] = await Promise.all([
    fetchText(new URL('frame.html', document.baseURI)),
    fetchText(frameScriptUrl),
    Promise.all(stylesheetLinks.map((link) => fetchText(link.href))),
  ]);

  if (!frameHtml.includes('/* JS */') || !frameHtml.includes('/* CSS */')) {
    throw new Error('frame.html must contain both /* JS */ and /* CSS */ placeholders.');
  }

  const inlinedFrameHtml = frameHtml
    .replace('/* JS */', frameScript)
    .replace(
      '/* CSS */',
      [
        ...stylesheets,
        ...Array.from(document.querySelectorAll<HTMLStyleElement>('style'), (style) =>
          style.textContent ?? '',
        ),
      ].join('\n\n'),
    );
  const frameUrl = URL.createObjectURL(new Blob([inlinedFrameHtml], { type: 'text/html' }));
  const iframe = document.createElement('iframe');

  iframe.sandbox.add('allow-scripts');
  iframe.src = frameUrl;
  iframe.style.width = '400px';
  iframe.style.height = '400px';
  document.body.appendChild(iframe);
}

void initializeSandboxFrame().catch((error: unknown) => {
  console.error('Failed to initialize sandbox iframe.', error);
});
