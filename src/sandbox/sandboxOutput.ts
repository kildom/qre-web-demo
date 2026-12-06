export async function showHTML(htmlFragment: string): Promise<void> {
  const output = document.createElement('div');
  output.className = 'qre-console-output';
  output.innerHTML = htmlFragment;
  document.body.append(output);
  window.scrollTo(0, document.body.scrollHeight);
}
