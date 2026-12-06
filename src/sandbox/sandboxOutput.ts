export async function showHTML(htmlFragment: string): Promise<void> {
  let output = document.querySelector<HTMLDivElement>('.qre-console-output');
  if (!output) {
    output = document.createElement('div');
    output.className = 'qre-console-output';
    document.body.append(output);
  }
  output.insertAdjacentHTML('beforeend', htmlFragment);
  window.scrollTo(0, document.body.scrollHeight);
}

export function clearOutput(): void {
  document.querySelector('.qre-console-output')?.remove();
}
