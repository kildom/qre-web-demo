import { useEffect, useRef, useState } from 'react';
import { Button, ButtonGroup, Card, H1, H5 } from '@blueprintjs/core';
import { initializeEditor, setEditorContent, type EditorLanguage } from './editor/editor.ts';
import SandboxExperiment from './sandbox/SandboxExperiment.tsx';
import { compress, decompress } from './worker/helperWorkerClient.ts';

const INITIAL_EDITOR_CONTENT = 'const greeting = "Hello, QRE";';

export default function App() {
  const [runCount, setRunCount] = useState(0);
  const [editorContent, setEditorContentState] = useState(INITIAL_EDITOR_CONTENT);
  const [editorLanguage, setEditorLanguage] = useState<EditorLanguage>('javascript');
  const [compressedText, setCompressedText] = useState('');
  const [compressionError, setCompressionError] = useState<string | null>(null);
  const [compressionBusy, setCompressionBusy] = useState(false);
  const editorHostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const editorHost = editorHostRef.current;
    if (!editorHost) {
      throw new Error('Could not find the editor host element.');
    }

    void initializeEditor(editorHost, setEditorContentState)
      .then(() => setEditorContent(INITIAL_EDITOR_CONTENT, 'javascript'));
  }, []);

  function selectEditorLanguage(language: EditorLanguage): void {
    setEditorLanguage(language);
    void setEditorContent(editorContent, language);
  }

  async function compressEditorContent(): Promise<void> {
    setCompressionBusy(true);
    setCompressionError(null);
    try {
      setCompressedText(await compress(editorContent));
    } catch (error) {
      setCompressionError(errorToString(error));
    } finally {
      setCompressionBusy(false);
    }
  }

  async function decompressEditorContent(): Promise<void> {
    setCompressionBusy(true);
    setCompressionError(null);
    try {
      const content = await decompress(compressedText);
      await setEditorContent(content, editorLanguage);
      setEditorContentState(content);
    } catch (error) {
      setCompressionError(errorToString(error));
    } finally {
      setCompressionBusy(false);
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#main" aria-label="QRE Playground home">
          <span className="brand-mark">Q</span>
          <span>QRE Playground</span>
        </a>
        <span className="topbar-note">QUICK REGULAR EXPRESSIONS</span>
      </header>

      <section className="welcome" id="main">
        <p className="eyebrow">A NEW PLAYGROUND IS TAKING SHAPE</p>
        <H1>Regular expressions, made readable.</H1>
        <p className="intro">
          Explore Quick Regular Expressions, a more expressive syntax for JavaScript regular
          expressions.
        </p>

        <Card className="example-card" elevation={0}>
          <div className="card-heading">
            <div>
              <p className="eyebrow">FIRST LOOK</p>
              <H5>Try the sample control</H5>
            </div>
            <span className="status-dot" aria-label="Ready" />
          </div>
          <p className="card-copy">
            Use this button to verify the starter interaction; the editor and sandbox experiments
            are below.
          </p>
          <Button
            intent="primary"
            icon="play"
            onClick={() => setRunCount((count) => count + 1)}
          >
            Run example
          </Button>
          {runCount > 0 && (
            <p className="run-result" role="status">
              Example run {runCount}
            </p>
          )}
        </Card>

        <Card className="editor-card" elevation={0}>
          <div className="editor-toolbar">
            <div>
              <p className="eyebrow">EDITOR PREVIEW</p>
              <H5>Test the editor module</H5>
            </div>
            <ButtonGroup aria-label="Editor language">
              <Button
                active={editorLanguage === 'javascript'}
                minimal
                onClick={() => selectEditorLanguage('javascript')}
              >
                JavaScript
              </Button>
              <Button
                active={editorLanguage === 'typescript'}
                minimal
                onClick={() => selectEditorLanguage('typescript')}
              >
                TypeScript
              </Button>
            </ButtonGroup>
          </div>
          <div className="editor-host" ref={editorHostRef} />
          <p className="editor-footer">
            {editorContent.length} characters · {editorLanguage}
          </p>
          <div className="compression-tools">
            <div className="compression-toolbar">
              <H5>Compressed text</H5>
              <ButtonGroup aria-label="Compression actions">
                <Button onClick={() => void compressEditorContent()} disabled={compressionBusy}>
                  Compress
                </Button>
                <Button
                  onClick={() => void decompressEditorContent()}
                  disabled={compressionBusy || compressedText.length === 0}
                >
                  Decompress
                </Button>
              </ButtonGroup>
            </div>
            <textarea
              aria-label="Compressed text"
              className="compressed-textarea"
              value={compressedText}
              onChange={(event) => setCompressedText(event.currentTarget.value)}
              spellCheck={false}
            />
            {compressionError && <p className="compression-error" role="alert">{compressionError}</p>}
          </div>
        </Card>

        <SandboxExperiment />
      </section>
    </main>
  );
}

function errorToString(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
