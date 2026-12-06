import '@blueprintjs/core/lib/css/blueprint.css';
import '../styles.css';
import { MessageRpc } from '../rpc/messageRpc.ts';
import { renderErrorHTML } from '../runner/consoleWrapper.ts';
import { showHTML } from './sandboxOutput.ts';
import { sandboxRpcSchemas } from './sandboxRpcSchema.ts';
import { run } from './sandboxWorkerClient.ts';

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
