import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Intent, OverlayToaster, type Toaster } from '@blueprintjs/core';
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
  viewState: undefined as unknown,
  saveEditorViewState: vi.fn(() => editor.viewState),
  restoreEditorViewState: vi.fn((viewState: unknown) => {
    editor.viewState = viewState;
  }),
  focusEditor: vi.fn(() => {
    document.querySelector<HTMLTextAreaElement>('[aria-label="Code editor"]')?.focus();
  }),
}));
const fileSharing = vi.hoisted(() => ({
  initialize: vi.fn((_callback: unknown) => () => {}),
  update: vi.fn(),
  share: vi.fn(async () => {}),
}));
const ACTIVE_FILE_ID_KEY = 'qre-web-demo-active-file';
const SAMPLE_SCRIPT = `\nconst sample = true;\n`;
const SAMPLE_HTML = `<script type="module" data-file="sample.js" title="Sample script">${SAMPLE_SCRIPT}</script>`;
const toastInstance = {
  show: vi.fn(() => 'toast-key'),
  dismiss: vi.fn(),
  clear: vi.fn(),
  getToasts: vi.fn(() => []),
} satisfies Toaster;

vi.mock('./storage/fileStorage.ts', () => ({
  ...storage,
}));
vi.mock('./worker/helperWorkerClient.ts', () => ({
  compress: vi.fn(async (value: string) => `compressed:${value}`),
  decompress: vi.fn(async (value: string) => value),
}));
vi.mock('./sharing/fileSharing.ts', () => ({
  initialize: fileSharing.initialize,
  update: fileSharing.update,
  share: fileSharing.share,
}));
vi.mock('./sandbox/SandboxOutput.tsx', () => ({
  default: ({ code, enabled, fileId }: { code: string; enabled: boolean; fileId: string | number | null }) => (
    <div data-testid="sandbox-output" data-enabled={enabled} data-file-id={fileId}>{code}</div>
  ),
}));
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
  saveEditorViewState: editor.saveEditorViewState,
  restoreEditorViewState: editor.restoreEditorViewState,
  focusEditor: editor.focusEditor,
}));

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    status: 200,
    text: async () => SAMPLE_HTML,
  })));
  window.localStorage.clear();
  window.sessionStorage.clear();
  storage.state.files = [];
  storage.state.contents.clear();
  storage.state.watchedId = null;
  storage.state.fileListCallback = undefined;
  storage.state.fileContentCallback = undefined;
  storage.state.nextId = 0;
  editor.onContentChange = undefined;
  editor.viewState = undefined;
  editor.saveEditorViewState.mockClear();
  editor.restoreEditorViewState.mockClear();
  editor.focusEditor.mockClear();
  toastInstance.show.mockClear();
  toastInstance.dismiss.mockClear();
  toastInstance.clear.mockClear();
  fileSharing.initialize.mockClear();
  fileSharing.initialize.mockImplementation(() => () => {});
  fileSharing.update.mockClear();
  fileSharing.share.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('QRE playground', () => {
  it('shows errors as closable, timed toasts instead of bars below the tabs', async () => {
    vi.spyOn(OverlayToaster, 'createAsync').mockResolvedValue(toastInstance);
    render(<App />);
    await screen.findByRole('tab', { name: /Intro\.js/ });
    storage.createFile.mockRejectedValueOnce(new Error('Storage is full.'));

    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    await waitFor(() => {
      expect(toastInstance.show).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'Could not create a JavaScript file: Storage is full.',
          intent: Intent.DANGER,
          isCloseButtonShown: true,
          timeout: 15000,
        }),
        'qre-playground-error',
      );
    });
    expect(document.querySelector('.app-error, .app-notice')).toBeNull();
  });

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

  it('initializes share-link updates and copies the current URL from the Share button', async () => {
    render(<App />);
    await screen.findByRole('tab', { name: /Intro\.js/ });

    await waitFor(() => {
      expect(fileSharing.initialize).toHaveBeenCalledOnce();
      expect(fileSharing.update).toHaveBeenCalledWith('Intro.js', expect.stringContaining('import qre'));
    });
    fireEvent.click(screen.getByRole('button', { name: 'Share' }));

    await waitFor(() => expect(fileSharing.share).toHaveBeenCalledOnce());
  });

  it('loads samples and opens an existing file with the same name and content', async () => {
    storage.state.files = [
      { id: 'different-content', name: 'different.js', order: 0 },
      { id: 'existing', name: 'sample.js', order: 1 },
    ];
    storage.state.contents.set('existing', SAMPLE_SCRIPT.trim());
    storage.state.contents.set('different-content', 'const different = true;');

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Sample/ }));
    const sampleItem = await screen.findByRole('menuitem', { name: /sample\.js/ });
    await waitFor(() => expect(sampleItem.getAttribute('aria-disabled')).not.toBe('true'));
    fireEvent.click(sampleItem);

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /sample\.js/ }).getAttribute('aria-selected')).toBe('true');
    });
    expect(storage.createFile).not.toHaveBeenCalled();
    expect(storage.getFileContent).toHaveBeenCalledWith('existing');
  });

  it('creates a sample file with trimmed script content when no matching file exists', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Sample/ }));
    const sampleItem = await screen.findByRole('menuitem', { name: /sample\.js/ });
    await waitFor(() => expect(sampleItem.getAttribute('aria-disabled')).not.toBe('true'));
    fireEvent.click(sampleItem);

    await waitFor(() => {
      expect(storage.createFile).toHaveBeenCalledWith('sample.js', 1, SAMPLE_SCRIPT.trim());
    });
    expect(await screen.findByRole('tab', { name: /sample\.js/ })).toBeTruthy();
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
    const secondTab = screen.getByRole('tab', { name: /Second\.js/ });
    const thirdTab = screen.getByRole('tab', { name: /Third\.js/ });
    const bounds = (left: number) => ({
      x: left,
      y: 0,
      left,
      right: left + 100,
      top: 0,
      bottom: 40,
      width: 100,
      height: 40,
      toJSON: () => ({}),
    });
    vi.spyOn(firstTab, 'getBoundingClientRect').mockReturnValue(bounds(0));
    vi.spyOn(secondTab, 'getBoundingClientRect').mockReturnValue(bounds(110));
    vi.spyOn(thirdTab, 'getBoundingClientRect').mockReturnValue(bounds(220));
    const tabsRow = firstTab.closest('.tabs-row');
    if (!tabsRow) throw new Error('Tabs row was not rendered.');
    const dragOverAt = (clientX: number) => fireEvent(
      tabsRow,
      new MouseEvent('dragover', { bubbles: true, clientX }),
    );

    fireEvent.dragStart(firstTab);
    expect(firstTab.classList.contains('file-tab-dragging')).toBe(true);
    dragOverAt(105);
    expect(secondTab.classList.contains('file-tab-drop-before')).toBe(true);
    dragOverAt(290);
    expect(thirdTab.classList.contains('file-tab-drop-after')).toBe(true);
    fireEvent(tabsRow, new MouseEvent('drop', { bubbles: true, clientX: 290 }));

    await waitFor(() => {
      expect(storage.reorderFiles).toHaveBeenCalledWith(['file-2', 'file-3', 'file-1']);
    });
    await waitFor(() => {
      expect(screen.getAllByRole('tab').map((tab) => tab.textContent?.trim()))
        .toEqual(['Second.js', 'Third.js', 'First.js']);
    });
  });

  it('restores the saved active file without synchronizing selection between windows', async () => {
    storage.state.files = [
      { id: 'file-1', name: 'First.js', order: 0 },
      { id: 'file-2', name: 'Second.js', order: 1 },
    ];
    storage.state.contents.set('file-1', 'const first = true;');
    storage.state.contents.set('file-2', 'const second = true;');
    window.localStorage.setItem(ACTIVE_FILE_ID_KEY, JSON.stringify('file-1'));
    window.sessionStorage.setItem(ACTIVE_FILE_ID_KEY, JSON.stringify('file-2'));

    const app = render(<App />);
    const editorElement = await screen.findByLabelText('Code editor') as HTMLTextAreaElement;
    await waitFor(() => expect(editorElement.value).toBe('const second = true;'));
    expect(screen.getByRole('tab', { name: /Second\.js/ }).getAttribute('aria-selected')).toBe('true');

    act(() => {
      window.dispatchEvent(new StorageEvent('storage', {
        key: ACTIVE_FILE_ID_KEY,
        oldValue: JSON.stringify('file-2'),
        newValue: JSON.stringify('file-1'),
      }));
    });

    expect(editorElement.value).toBe('const second = true;');

    fireEvent.click(screen.getByRole('tab', { name: /First\.js/ }));
    await waitFor(() => expect(editorElement.value).toBe('const first = true;'));
    expect(screen.getByRole('tab', { name: /First\.js/ }).getAttribute('aria-selected')).toBe('true');
    expect(window.sessionStorage.getItem(ACTIVE_FILE_ID_KEY)).toBe(JSON.stringify('file-1'));

    app.unmount();
    render(<App />);
    const restoredEditor = await screen.findByLabelText('Code editor') as HTMLTextAreaElement;
    await waitFor(() => expect(restoredEditor.value).toBe('const first = true;'));
    expect(screen.getByRole('tab', { name: /First\.js/ }).getAttribute('aria-selected')).toBe('true');
  });

  it('keeps sandbox execution disabled until the selected file content is loaded', async () => {
    storage.state.files = [
      { id: 'file-1', name: 'First.js', order: 0 },
      { id: 'file-2', name: 'Second.js', order: 1 },
    ];
    storage.state.contents.set('file-1', 'const first = true;');
    storage.state.contents.set('file-2', 'const second = true;');
    window.localStorage.setItem(ACTIVE_FILE_ID_KEY, JSON.stringify('file-1'));

    let resolveSecondContent!: (content: string | undefined) => void;
    const secondContent = new Promise<string | undefined>((resolve) => {
      resolveSecondContent = resolve;
    });
    storage.getFileContent.mockImplementation(async (id) => (
      id === 'file-2' ? secondContent : storage.state.contents.get(String(id))
    ));

    render(<App />);
    const output = await screen.findByTestId('sandbox-output');
    await waitFor(() => expect(output.dataset.enabled).toBe('true'));

    fireEvent.click(screen.getByRole('tab', { name: /Second\.js/ }));
    expect(output.dataset.fileId).toBe('file-2');
    expect(output.dataset.enabled).toBe('false');

    resolveSecondContent('const second = true;');
    await waitFor(() => expect(output.dataset.enabled).toBe('true'));
    expect(output.textContent).toBe('const second = true;');
  });

  it('restores each tab view state and focuses the editor after switching tabs', async () => {
    storage.state.files = [
      { id: 'file-1', name: 'First.js', order: 0 },
      { id: 'file-2', name: 'Second.js', order: 1 },
    ];
    storage.state.contents.set('file-1', 'const first = true;');
    storage.state.contents.set('file-2', 'const second = true;');

    render(<App />);
    const editorElement = await screen.findByLabelText('Code editor') as HTMLTextAreaElement;
    await waitFor(() => expect(editorElement.value).toBe('const first = true;'));

    const firstViewState = { cursor: 'first' };
    const secondViewState = { cursor: 'second' };
    editor.viewState = firstViewState;
    fireEvent.click(screen.getByRole('tab', { name: /Second\.js/ }));
    await waitFor(() => expect(editorElement.value).toBe('const second = true;'));
    expect(editor.saveEditorViewState).toHaveBeenCalledOnce();
    expect(editor.restoreEditorViewState).toHaveBeenLastCalledWith(undefined);
    expect(document.activeElement).toBe(editorElement);

    editor.viewState = secondViewState;
    fireEvent.click(screen.getByRole('tab', { name: /First\.js/ }));
    await waitFor(() => expect(editorElement.value).toBe('const first = true;'));
    expect(editor.restoreEditorViewState).toHaveBeenLastCalledWith(firstViewState);
    expect(document.activeElement).toBe(editorElement);

    fireEvent.click(screen.getByRole('tab', { name: /Second\.js/ }));
    await waitFor(() => expect(editorElement.value).toBe('const second = true;'));
    expect(editor.restoreEditorViewState).toHaveBeenLastCalledWith(secondViewState);
    expect(editor.focusEditor).toHaveBeenCalledTimes(3);
  });

  it('omits license information from the About dialog', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'About' }));

    expect(await screen.findByText('About Quick Regular Expressions')).toBeTruthy();
    expect(screen.queryByText('License information')).toBeNull();
  });
});
