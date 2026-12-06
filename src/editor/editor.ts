export type EditorLanguage = 'javascript' | 'typescript';
export type EditorContentChangeCallback = (content: string) => void;

const TEXTAREA_CLASS_NAME = 'qre-editor-textarea';

let textarea: HTMLTextAreaElement | undefined;
let contentChangeCallback: EditorContentChangeCallback | undefined;
let currentContent = '';

export async function initializeEditor(
  container: HTMLElement,
  onContentChange: EditorContentChangeCallback,
): Promise<void> {
  contentChangeCallback = onContentChange;

  if (!textarea) {
    textarea = document.createElement('textarea');
    textarea.className = TEXTAREA_CLASS_NAME;
    textarea.setAttribute('aria-label', 'Code editor');
    textarea.autocapitalize = 'off';
    textarea.autocomplete = 'off';
    textarea.spellcheck = false;
    textarea.addEventListener('input', onInput);
  }

  container.append(textarea);
}

export async function setEditorContent(code: string, language: EditorLanguage): Promise<void> {
  if (!textarea) {
    throw new Error('Editor has not been initialized.');
  }
  if (!isEditorLanguage(language)) {
    throw new TypeError(`Unsupported editor language: ${language}`);
  }

  textarea.dataset.language = language;
  if (textarea.value !== code) {
    textarea.value = code;
    currentContent = code;
    contentChangeCallback?.(code);
  }
}

function onInput(): void {
  if (!textarea || textarea.value === currentContent) {
    return;
  }

  currentContent = textarea.value;
  contentChangeCallback?.(currentContent);
}

function isEditorLanguage(language: string): language is EditorLanguage {
  return language === 'javascript' || language === 'typescript';
}
