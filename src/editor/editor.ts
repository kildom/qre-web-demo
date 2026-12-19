import * as monaco from 'monaco-editor/editor/editor.api.js';
import 'monaco-editor/language/typescript/monaco.contribution.js';
import 'monaco-editor/languages/definitions/javascript/register.js';
import 'monaco-editor/editor/contrib/semanticTokens/browser/documentSemanticTokens.js';
import 'monaco-editor/editor/contrib/semanticTokens/browser/viewportSemanticTokens.js';
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import TypeScriptWorker from 'monaco-editor/language/typescript/ts.worker.js?worker';
import { setupQreSyntax } from './qreLanguage.ts';

export type EditorLanguage = 'javascript' | 'typescript';
export type EditorContentChangeCallback = (content: string) => void;
export type EditorViewState = monaco.editor.ICodeEditorViewState;

globalThis.MonacoEnvironment = {
  ...globalThis.MonacoEnvironment,
  getWorker(_workerId, label) {
    if (label === 'javascript' || label === 'typescript') {
      return new TypeScriptWorker();
    }
    return new EditorWorker();
  },
};

let editor: monaco.editor.IStandaloneCodeEditor | undefined;
let contentChangeCallback: EditorContentChangeCallback | undefined;
let editorLanguage: EditorLanguage = 'javascript';
let qreSyntaxRegistration: { dispose(): void } | undefined;

export async function initializeEditor(
  container: HTMLElement,
  onContentChange: EditorContentChangeCallback,
): Promise<void> {
  contentChangeCallback = onContentChange;
  qreSyntaxRegistration ??= setupQreSyntax(monaco);

  if (editor) {
    const editorNode = editor.getDomNode();
    if (!editorNode) {
      throw new Error('Monaco editor has no DOM node.');
    }
    container.append(editorNode);
    return;
  }

  editor = monaco.editor.create(container, {
    value: '',
    language: 'javascript',
    theme: 'vs-dark',
    'semanticHighlighting.enabled': true,
    ariaLabel: 'Code editor',
    automaticLayout: true,
  });
  editor.onDidChangeModelContent(() => {
    contentChangeCallback?.(editor?.getValue() ?? '');
  });
}

export async function setEditorContent(code: string, language: EditorLanguage): Promise<void> {
  if (!editor) {
    throw new Error('Editor has not been initialized.');
  }

  let activeLanguage = language;
  if (activeLanguage !== 'javascript') {
    console.error(`Unsupported editor language: ${activeLanguage}. Falling back to JavaScript.`);
    activeLanguage = 'javascript';
  }

  const model = editor.getModel();
  if (model && (editorLanguage !== activeLanguage || language !== activeLanguage)) {
    monaco.editor.setModelLanguage(model, activeLanguage);
    editorLanguage = activeLanguage;
  }
  if (editor.getValue() !== code) {
    editor.setValue(code);
  }
}

export function saveEditorViewState(): EditorViewState | null {
  if (!editor) {
    throw new Error('Editor has not been initialized.');
  }
  return editor.saveViewState();
}

export function restoreEditorViewState(viewState: EditorViewState | undefined): void {
  if (!editor) {
    throw new Error('Editor has not been initialized.');
  }
  if (viewState) editor.restoreViewState(viewState);
}

export function focusEditor(): void {
  if (!editor) {
    throw new Error('Editor has not been initialized.');
  }
  editor.focus();
}
