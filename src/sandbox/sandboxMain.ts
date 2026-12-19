import '@blueprintjs/core/lib/css/blueprint.css';
import './sandbox.css';
import { MessageRpc } from '../rpc/messageRpc.ts';
import { renderErrorHTML } from '../runner/consoleWrapper.ts';
import { clearOutput, setStatus, showHTML } from './sandboxOutput.ts';
import { sandboxRpcSchemas } from './sandboxRpcSchema.ts';
import { run, terminateWorker } from './sandboxWorkerClient.ts';

const parentWindow = window.parent;
const rpc = new MessageRpc((message) => parentWindow.postMessage(message, '*'));
let activeRunId = 0;

window.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (event.source === parentWindow) {
    rpc.message(event.data);
  }
});

rpc.registerFunction('run', async (...args: unknown[]) => {
  const runId = ++activeRunId;
  const startTime = performance.now();
  clearOutput();
  setStatus({ state: 'running' });
  try {
    const [code, fileName] = sandboxRpcSchemas.run.args.parse(args);
    await run(code, fileName);
  } catch (error) {
    if (runId === activeRunId) {
      try {
        await showHTML(renderErrorHTML(error));
      } catch (renderError) {
        console.error('Failed to display a sandbox run error.', renderError);
      }
    }
  } finally {
    if (runId === activeRunId) {
      setStatus({ state: 'done', durationMs: performance.now() - startTime });
    }
  }
});

rpc.registerFunction('terminate', (...args: unknown[]) => {
  sandboxRpcSchemas.terminate.args.parse(args);
  activeRunId++;
  terminateWorker();
  setStatus({ state: 'terminated' });
  return Promise.resolve();
});

rpc.init(['run', 'terminate']);
