import '@blueprintjs/core/lib/css/blueprint.css';
import './styles.css';
import { MessageRpc } from './rpc/messageRpc.ts';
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
  const [code, type] = sandboxRpcSchemas.run.args.parse(args);
  console.log("From frame", code, type);
  await run(code, type);
});

rpc.init(['run']);
