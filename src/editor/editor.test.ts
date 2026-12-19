import { beforeEach, describe, expect, it, vi } from 'vitest';

const monacoMock = vi.hoisted(() => ({
  editor: {
    create: vi.fn(),
    setModelLanguage: vi.fn(),
  },
  languages: {
    registerDocumentSemanticTokensProvider: vi.fn(() => ({ dispose: vi.fn() })),
  },
}));

vi.mock('monaco-editor/editor/editor.api.js', () => monacoMock);
vi.mock('monaco-editor/language/typescript/monaco.contribution.js', () => ({}));
vi.mock('monaco-editor/languages/definitions/javascript/register.js', () => ({}));
vi.mock('monaco-editor/editor/contrib/semanticTokens/browser/documentSemanticTokens.js', () => ({}));
vi.mock('monaco-editor/editor/contrib/semanticTokens/browser/viewportSemanticTokens.js', () => ({}));
vi.mock('monaco-editor/editor/editor.worker.js?worker', () => ({
  default: class EditorWorker {},
}));
vi.mock('monaco-editor/language/typescript/ts.worker.js?worker', () => ({
  default: class TypeScriptWorker {},
}));

import {
  focusEditor,
  initializeEditor,
  restoreEditorViewState,
  saveEditorViewState,
  setEditorContent,
} from './editor.ts';

describe('editor module', () => {
  beforeEach(() => {
    monacoMock.editor.create.mockReset();
    monacoMock.editor.setModelLanguage.mockReset();
    monacoMock.languages.registerDocumentSemanticTokensProvider.mockReset();
    monacoMock.languages.registerDocumentSemanticTokensProvider.mockReturnValue({ dispose: vi.fn() });
  });

  it('uses one Monaco editor and falls back to JavaScript for unsupported languages', async () => {
    await expect(setEditorContent('not ready', 'javascript')).rejects.toThrow(
      'Editor has not been initialized.',
    );

    const model = {};
    const listeners: Array<() => void> = [];
    const editorNode = document.createElement('div');
    let value = '';
    const viewState = {
      cursorState: [],
      viewState: {
        scrollLeft: 0,
        firstPosition: { lineNumber: 1, column: 1 },
        firstPositionDeltaTop: 0,
      },
      contributionsState: {},
    };
    const restoreViewState = vi.fn();
    const focus = vi.fn();
    const fakeEditor = {
      getDomNode: () => editorNode,
      getModel: () => model,
      getValue: () => value,
      setValue: (content: string) => {
        value = content;
        listeners.forEach((listener) => listener());
      },
      saveViewState: () => viewState,
      restoreViewState,
      focus,
      onDidChangeModelContent: (listener: () => void) => {
        listeners.push(listener);
        return { dispose: vi.fn() };
      },
    };
    monacoMock.editor.create.mockReturnValue(fakeEditor);

    const firstContainer = document.createElement('div');
    const firstChanges: string[] = [];
    await initializeEditor(firstContainer, (content) => firstChanges.push(content));

    expect(monacoMock.languages.registerDocumentSemanticTokensProvider).toHaveBeenCalledTimes(2);
    expect(monacoMock.languages.registerDocumentSemanticTokensProvider).toHaveBeenNthCalledWith(
      1,
      'javascript',
      expect.objectContaining({
        getLegend: expect.any(Function),
        provideDocumentSemanticTokens: expect.any(Function),
      }),
    );

    expect(monacoMock.editor.create).toHaveBeenCalledWith(
      firstContainer,
      expect.objectContaining({
        language: 'javascript',
        ariaLabel: 'Code editor',
        automaticLayout: true,
        'semanticHighlighting.enabled': true,
      }),
    );
    await setEditorContent('const example = 1;', 'javascript');
    expect(value).toBe('const example = 1;');
    expect(firstChanges).toEqual(['const example = 1;']);

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    await setEditorContent('const example: number = 1;', 'typescript');
    expect(consoleError).toHaveBeenCalledWith(
      'Unsupported editor language: typescript. Falling back to JavaScript.',
    );
    expect(monacoMock.editor.setModelLanguage).toHaveBeenLastCalledWith(model, 'javascript');

    value = 'const edited = true;';
    listeners.forEach((listener) => listener());
    expect(firstChanges).toEqual([
      'const example = 1;',
      'const example: number = 1;',
      'const edited = true;',
    ]);

    const secondContainer = document.createElement('div');
    const secondChanges: string[] = [];
    await initializeEditor(secondContainer, (content) => secondChanges.push(content));
    await setEditorContent('const moved = true;', 'javascript');

    expect(monacoMock.editor.create).toHaveBeenCalledTimes(1);
    expect(secondContainer.firstChild).toBe(editorNode);
    expect(secondChanges).toEqual(['const moved = true;']);

    expect(saveEditorViewState()).toBe(viewState);
    restoreEditorViewState(viewState);
    focusEditor();
    expect(restoreViewState).toHaveBeenCalledWith(viewState);
    expect(focus).toHaveBeenCalledOnce();
  });
});
