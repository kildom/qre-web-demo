import '@blueprintjs/core/lib/css/blueprint.css';
import './styles.css';
import { MessageRpc } from './rpc/messageRpc.ts';
import { renderErrorHTML } from './runner/consoleWrapper.ts';
import { sandboxRpcSchemas } from './sandbox/sandboxRpcSchema.ts';
import { run } from './worker/workerClient.ts';

const parentWindow = window.parent;
const rpc = new MessageRpc((message) => parentWindow.postMessage(message, '*'));

window.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (event.source === parentWindow) {
    rpc.message(event.data);
  }
});

rpc.registerFunction('run', async (...args: unknown[]) => {
  try {
    const [code] = sandboxRpcSchemas.run.args.parse(args);
    await run(code, showHTML);
  } catch (error) {
    try {
      await showHTML(renderErrorHTML(error));
    } catch (renderError) {
      console.error('Failed to display a sandbox run error.', renderError);
    }
  }
});

rpc.init(['run']);

async function showHTML(htmlFragment: string): Promise<void> {
  const output = document.createElement('div');
  output.className = 'qre-console-output';
  output.innerHTML = htmlFragment;
  document.body.append(output);
  window.scrollTo(0, document.body.scrollHeight);
}
