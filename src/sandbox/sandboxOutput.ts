export async function showHTML(htmlFragment: string): Promise<void> {
  let output = document.querySelector<HTMLDivElement>('.qre-console-output');
  if (!output) {
    output = document.createElement('div');
    output.className = 'qre-console-output';
    const status = document.querySelector('.qre-console-status');
    if (status) {
      document.body.insertBefore(output, status);
    } else {
      document.body.append(output);
    }
  }
  output.insertAdjacentHTML('beforeend', htmlFragment);
  window.scrollTo(0, document.body.scrollHeight);
}

export function clearOutput(): void {
  document.querySelector('.qre-console-output')?.remove();
}

export type SandboxExecutionStatus =
  | { state: 'running' }
  | { state: 'terminated' }
  | { state: 'done'; durationMs: number };

export function setStatus(status: SandboxExecutionStatus): void {
  let statusElement = document.querySelector<HTMLDivElement>('.qre-console-status');
  if (!statusElement) {
    statusElement = document.createElement('div');
    statusElement.className = 'qre-console-status';
    statusElement.setAttribute('role', 'status');
    statusElement.setAttribute('aria-live', 'polite');
    document.body.append(statusElement);
  }

  statusElement.dataset.state = status.state;
  if (status.state === 'running') {
    const pulse = document.createElement('span');
    pulse.className = 'qre-console-status-pulse';
    pulse.setAttribute('aria-hidden', 'true');
    for (const character of ['◐', '◓', '◑', '◒']) {
      const frame = document.createElement('span');
      frame.textContent = character;
      pulse.append(frame);
    }
    statusElement.replaceChildren(pulse, document.createTextNode('   Running...'));
  } else if (status.state === 'terminated') {
    statusElement.textContent = '⚠️ Terminated. The code takes to long to execute.';
  } else {
    statusElement.textContent = `✔ Done in ${status.durationMs.toFixed(1)} ms`;
  }
}
