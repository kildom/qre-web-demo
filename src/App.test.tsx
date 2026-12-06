import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.tsx';

const workerRpc = vi.hoisted(() => ({
  compress: vi.fn(async (value: string) => `compressed:${value}`),
  decompress: vi.fn(async (value: string) => `decompressed:${value}`),
}));

vi.mock('./worker/helperWorkerClient.ts', () => workerRpc);
vi.mock('./sandbox/SandboxExperiment.tsx', () => ({ default: () => null }));
vi.mock('./editor/editor.ts', () => ({
  initializeEditor: async (container: HTMLElement, onContentChange: (content: string) => void) => {
    const editor = document.createElement('textarea');
    editor.setAttribute('aria-label', 'Code editor');
    editor.addEventListener('input', () => onContentChange(editor.value));
    container.append(editor);
  },
  setEditorContent: async (content: string) => {
    const editor = document.querySelector<HTMLTextAreaElement>('[aria-label="Code editor"]');
    if (editor && editor.value !== content) {
      editor.value = content;
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    }
  },
}));

afterEach(() => cleanup());

describe('QRE playground starter page', () => {
  it('renders a Blueprint button and updates after a click', () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'Run example' }));

    expect(screen.getByRole('status').textContent).toBe('Example run 1');
  });

  it('mounts the JavaScript editor preview', async () => {
    render(<App />);

    expect(await screen.findByLabelText('Code editor')).toBeTruthy();
    expect(screen.getByText(/characters · JavaScript$/)).toBeTruthy();
  });

  it('compresses editor content and decompresses text back into the editor', async () => {
    workerRpc.compress.mockResolvedValueOnce('encoded value');
    workerRpc.decompress.mockResolvedValueOnce('const restored = true;');
    render(<App />);

    const editor = await screen.findByLabelText('Code editor') as HTMLTextAreaElement;
    await waitFor(() => expect(editor.value).toBe('const greeting = "Hello, QRE";'));

    fireEvent.click(screen.getByRole('button', { name: 'Compress' }));
    const compressedText = screen.getByLabelText('Compressed text') as HTMLTextAreaElement;
    await waitFor(() => expect(compressedText.value).toBe('encoded value'));
    expect(workerRpc.compress).toHaveBeenCalledWith('const greeting = "Hello, QRE";');

    fireEvent.change(compressedText, { target: { value: 'user-edited value' } });
    fireEvent.click(screen.getByRole('button', { name: 'Decompress' }));

    await waitFor(() => expect(editor.value).toBe('const restored = true;'));
    expect(workerRpc.decompress).toHaveBeenCalledWith('user-edited value');
  });
});
