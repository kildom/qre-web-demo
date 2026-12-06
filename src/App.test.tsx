import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.tsx';

const storage = vi.hoisted(() => {
  const state: {
    files: Array<{ id: string; name: string; order: number }>;
    contents: Map<string, string>;
    watchedId: string | number | null;
    fileListCallback: ((files: readonly { id: string; name: string; order: number }[]) => void) | undefined;
    fileContentCallback: ((file: { id: string | number; name: string | null; order: number | null; content: string | null }) => void) | undefined;
    nextId: number;
  } = {
    files: [],
    contents: new Map(),
    watchedId: null,
    fileListCallback: undefined,
    fileContentCallback: undefined,
    nextId: 0,
  };

  return {
    state,
    initializeFileStorage: vi.fn(async () => {}),
    listFiles: vi.fn(async () => state.files.map((file) => ({ ...file }))),
    getFileContent: vi.fn(async (id: string | number) => state.contents.get(String(id))),
    createFile: vi.fn(async (name: string, order: number, content = '') => {
      const id = `file-${++state.nextId}`;
      state.files.push({ id, name, order });
      state.contents.set(id, content);
      state.fileListCallback?.(state.files.map((file) => ({ ...file })));
      return id;
    }),
    deleteFile: vi.fn(async (id: string | number) => {
      state.files = state.files.filter((file) => file.id !== String(id));
      state.contents.delete(String(id));
      state.fileListCallback?.(state.files.map((file) => ({ ...file })));
    }),
    renameFile: vi.fn(async (id: string | number, name: string) => {
      state.files = state.files.map((file) => file.id === String(id) ? { ...file, name } : file);
      state.fileListCallback?.(state.files.map((file) => ({ ...file })));
    }),
    reorderFiles: vi.fn(async (ids: readonly (string | number)[]) => {
      state.files = ids.map((id, order) => {
        const file = state.files.find((candidate) => candidate.id === String(id));
        if (!file) throw new Error(`Unknown file: ${id}`);
        return { ...file, order };
      });
      state.fileListCallback?.(state.files.map((file) => ({ ...file })));
    }),
    setFileContent: vi.fn(async (id: string | number, content: string) => {
      state.contents.set(String(id), content);
      const file = state.files.find((candidate) => candidate.id === String(id));
      if (file && state.watchedId === id) {
        state.fileContentCallback?.({ ...file, content });
      }
    }),
    setFileContentChangeCallback: vi.fn((callback: typeof state.fileContentCallback) => {
      state.fileContentCallback = callback;
    }),
    setFileListChangeCallback: vi.fn((callback: typeof state.fileListCallback) => {
      state.fileListCallback = callback;
    }),
    setWatchedFile: vi.fn(async (id: string | number | null) => {
      state.watchedId = id;
      const file = state.files.find((candidate) => candidate.id === String(id));
      if (file) {
        state.fileContentCallback?.({
          ...file,
          content: state.contents.get(file.id) ?? null,
        });
      }
    }),
  };
});

const editor = vi.hoisted(() => ({
  onContentChange: undefined as ((content: string) => void) | undefined,
}));
const ACTIVE_FILE_ID_KEY = 'qre-web-demo-active-file';

vi.mock('./storage/fileStorage.ts', () => ({
  ...storage,
}));
vi.mock('./worker/helperWorkerClient.ts', () => ({
  compress: vi.fn(async (value: string) => `compressed:${value}`),
  decompress: vi.fn(async (value: string) => value),
}));
vi.mock('./sandbox/SandboxOutput.tsx', () => ({ default: () => null }));
vi.mock('./editor/editor.ts', () => ({
  initializeEditor: async (container: HTMLElement, onContentChange: (content: string) => void) => {
    editor.onContentChange = onContentChange;
    const editorElement = document.createElement('textarea');
    editorElement.setAttribute('aria-label', 'Code editor');
    editorElement.addEventListener('input', () => onContentChange(editorElement.value));
    container.append(editorElement);
  },
  setEditorContent: async (content: string) => {
    const editorElement = document.querySelector<HTMLTextAreaElement>('[aria-label="Code editor"]');
    if (editorElement && editorElement.value !== content) {
      editorElement.value = content;
      editor.onContentChange?.(content);
    }
  },
}));

beforeEach(() => {
  window.localStorage.clear();
  storage.state.files = [];
  storage.state.contents.clear();
  storage.state.watchedId = null;
  storage.state.fileListCallback = undefined;
  storage.state.fileContentCallback = undefined;
  storage.state.nextId = 0;
  editor.onContentChange = undefined;
});

afterEach(() => cleanup());

describe('QRE playground', () => {
  it('creates a JavaScript starter file and renders the updated toolbar', async () => {
    render(<App />);

    expect(await screen.findByRole('tab', { name: /Intro\.js/ })).toBeTruthy();
    const addButton = screen.getByRole('button', { name: 'Add' });
    expect(addButton.closest('.tabs-row')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Sample/ })).toBeTruthy();
    expect(screen.queryByText('Web Demo')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Download' })).toBeNull();

    fireEvent.click(addButton);

    expect(await screen.findByRole('tab', { name: /Untitled\.js/ })).toBeTruthy();
    expect(storage.createFile).toHaveBeenLastCalledWith(
      'Untitled.js',
      1,
      expect.stringContaining('import qre from "qre"'),
    );
  });

  it('persists editor changes and applies content updates from another tab', async () => {
    render(<App />);
    const editorElement = await screen.findByLabelText('Code editor') as HTMLTextAreaElement;
    await waitFor(() => expect(editorElement.value).toContain('import qre from "qre"'));
    const file = await waitFor(() => {
      expect(storage.state.files).toHaveLength(1);
      return storage.state.files[0]!;
    });

    fireEvent.input(editorElement, { target: { value: 'const local = true;' } });
    await waitFor(() => expect(storage.state.contents.get(file.id)).toBe('const local = true;'));

    act(() => {
      storage.state.fileContentCallback?.({
        ...file,
        content: 'const updatedInAnotherTab = true;',
      });
    });

    await waitFor(() => expect(editorElement.value).toBe('const updatedInAnotherTab = true;'));
  });

  it('reorders tabs by dragging and persists their new order', async () => {
    storage.state.files = [
      { id: 'file-1', name: 'First.js', order: 0 },
      { id: 'file-2', name: 'Second.js', order: 1 },
      { id: 'file-3', name: 'Third.js', order: 2 },
    ];
    for (const file of storage.state.files) {
      storage.state.contents.set(file.id, `// ${file.name}`);
    }

    render(<App />);
    const firstTab = await screen.findByRole('tab', { name: /First\.js/ });
    const thirdTab = screen.getByRole('tab', { name: /Third\.js/ });

    fireEvent.dragStart(firstTab);
    fireEvent.dragOver(thirdTab);
    expect(thirdTab.classList.contains('file-tab-drop-after')).toBe(true);
    fireEvent.drop(thirdTab);

    await waitFor(() => {
      expect(storage.reorderFiles).toHaveBeenCalledWith(['file-2', 'file-3', 'file-1']);
    });
    await waitFor(() => {
      expect(screen.getAllByRole('tab').map((tab) => tab.textContent?.trim()))
        .toEqual(['Second.js', 'Third.js', 'First.js']);
    });
  });

  it('restores the saved active file and follows a newer selection from another window', async () => {
    storage.state.files = [
      { id: 'file-1', name: 'First.js', order: 0 },
      { id: 'file-2', name: 'Second.js', order: 1 },
    ];
    storage.state.contents.set('file-1', 'const first = true;');
    storage.state.contents.set('file-2', 'const second = true;');
    window.localStorage.setItem(ACTIVE_FILE_ID_KEY, JSON.stringify('file-2'));

    render(<App />);
    const editorElement = await screen.findByLabelText('Code editor') as HTMLTextAreaElement;
    await waitFor(() => expect(editorElement.value).toBe('const second = true;'));
    expect(screen.getByRole('tab', { name: /Second\.js/ }).getAttribute('aria-selected')).toBe('true');

    const previousValue = window.localStorage.getItem(ACTIVE_FILE_ID_KEY);
    const nextValue = JSON.stringify('file-1');
    window.localStorage.setItem(ACTIVE_FILE_ID_KEY, nextValue);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', {
        key: ACTIVE_FILE_ID_KEY,
        oldValue: previousValue,
        newValue: nextValue,
      }));
    });

    await waitFor(() => expect(editorElement.value).toBe('const first = true;'));
    expect(screen.getByRole('tab', { name: /First\.js/ }).getAttribute('aria-selected')).toBe('true');
    expect(window.localStorage.getItem(ACTIVE_FILE_ID_KEY)).toBe(nextValue);
  });

  it('omits license information from the About dialog', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'About' }));

    expect(await screen.findByText('About Quick Regular Expressions')).toBeTruthy();
    expect(screen.queryByText('License information')).toBeNull();
  });
});
