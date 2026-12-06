import { fireEvent } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { initializeEditor, setEditorContent } from './editor.ts';

describe('editor module', () => {
  it('creates a full-area textarea and reports user and programmatic content changes', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    const changes: string[] = [];

    await initializeEditor(container, (content) => changes.push(content));
    const textarea = container.querySelector<HTMLTextAreaElement>('textarea');
    expect(textarea).not.toBeNull();
    if (!textarea) {
      return;
    }

    expect(textarea.getAttribute('aria-label')).toBe('Code editor');
    await setEditorContent('const example = 1;', 'javascript');
    expect(textarea.value).toBe('const example = 1;');
    expect(textarea.dataset.language).toBe('javascript');
    expect(changes).toEqual(['const example = 1;']);

    await setEditorContent('const example: number = 1;', 'typescript');
    expect(textarea.value).toBe('const example: number = 1;');
    expect(textarea.dataset.language).toBe('typescript');

    textarea.value = 'const edited = true;';
    fireEvent.input(textarea);
    expect(changes).toEqual([
      'const example = 1;',
      'const example: number = 1;',
      'const edited = true;',
    ]);
  });
});
