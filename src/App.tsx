import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alignment,
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  Intent,
  Icon,
  InputGroup,
  Menu,
  MenuItem,
  Navbar,
  OverlayToaster,
  PopoverNext,
  Tab,
  Tabs,
  type ToastProps,
  type Toaster,
} from '@blueprintjs/core';
import {
  focusEditor,
  initializeEditor,
  restoreEditorViewState,
  saveEditorViewState,
  setEditorContent,
  type EditorViewState,
} from './editor/editor.ts';
import {
  createFile,
  deleteFile,
  getFileContent,
  initializeFileStorage,
  listFiles,
  reorderFiles,
  renameFile,
  setFileContent,
  setFileContentChangeCallback,
  setFileListChangeCallback,
  setWatchedFile,
  type FileId,
  type FileInfo,
} from './storage/fileStorage.ts';
import SandboxOutput from './sandbox/SandboxOutput.tsx';
import { initialize as initializeSharing, share, update as updateSharedFile } from './sharing/fileSharing.ts';

const INITIAL_FILE_NAME = 'Intro.js';
const INITIAL_FILE_CONTENT = `// Import Quick Regular Expressions\nimport qre from "qre";\n\nconst yourExpression = qre\`\`;\n`;
const ACTIVE_FILE_ID_KEY = 'qre-web-demo-active-file';
const ERROR_TOAST_KEY = 'qre-playground-error';

interface SampleScript {
  name: string;
  title: string;
  content: string;
}

type TabDropPosition = 'before' | 'after';

interface TabDropTarget {
  id: FileId;
  position: TabDropPosition;
}

export default function App() {
  const [files, setFiles] = useState<readonly FileInfo[]>([]);
  const [activeFileId, setActiveFileId] = useState<FileId | null>(null);
  const [displayedFileId, setDisplayedFileId] = useState<FileId | null>(null);
  const [editorContent, setEditorContentState] = useState('');
  const [storageReady, setStorageReady] = useState(false);
  const [editorReady, setEditorReady] = useState(false);
  const [sharingReady, setSharingReady] = useState(false);
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const [samples, setSamples] = useState<readonly SampleScript[]>([]);
  const [samplesLoaded, setSamplesLoaded] = useState(false);
  const [renamingFileId, setRenamingFileId] = useState<FileId | null>(null);
  const [renamingValue, setRenamingValue] = useState('');
  const editorHostRef = useRef<HTMLDivElement>(null);
  const activeFileIdRef = useRef<FileId | null>(null);
  const displayedFileIdRef = useRef<FileId | null>(null);
  const filesRef = useRef<readonly FileInfo[]>([]);
  const editorViewStatesRef = useRef(new Map<FileId, EditorViewState>());
  const storageReadyRef = useRef(false);
  const selectionVersionRef = useRef(0);
  const creatingInitialFileRef = useRef(false);
  const draggedFileIdRef = useRef<FileId | null>(null);
  const dropTargetRef = useRef<TabDropTarget | null>(null);
  const [draggedFileId, setDraggedFileId] = useState<FileId | null>(null);
  const [dropTarget, setDropTarget] = useState<TabDropTarget | null>(null);

  const reportError = useCallback((context: string, error: unknown) => {
    console.error(context, error);
    showToast({
      message: `${context}: ${errorToString(error)}`,
      intent: Intent.DANGER,
      icon: 'error',
      isCloseButtonShown: true,
      timeout: 15000,
    }, ERROR_TOAST_KEY);
  }, []);

  const activateFile = useCallback(async (id: FileId): Promise<void> => {
    try {
      window.sessionStorage.setItem(ACTIVE_FILE_ID_KEY, JSON.stringify(id));
    } catch (error) {
      reportError('Could not save the active file', error);
    }
    const previousId = activeFileIdRef.current;
    if (previousId === id) return;

    const displayedId = displayedFileIdRef.current;
    if (displayedId !== null && filesRef.current.some((file) => file.id === displayedId)) {
      const viewState = saveEditorViewState();
      if (viewState) {
        editorViewStatesRef.current.set(displayedId, viewState);
      } else {
        editorViewStatesRef.current.delete(displayedId);
      }
    }

    const selectionVersion = ++selectionVersionRef.current;
    activeFileIdRef.current = id;
    setActiveFileId(id);
    setDisplayedFileId(null);
    setRenamingFileId(null);
    try {
      await setWatchedFile(id);
      const content = await getFileContent(id);
      if (selectionVersion !== selectionVersionRef.current || content === undefined) return;
      setEditorContentState(content);
      await setEditorContent(content, 'javascript');
      displayedFileIdRef.current = id;
      setDisplayedFileId(id);
      restoreEditorViewState(editorViewStatesRef.current.get(id));
      if (previousId !== null) focusEditor();
    } catch (error) {
      reportError('Could not open the selected file', error);
    }
  }, [reportError]);

  const handleEditorContentChange = useCallback((content: string) => {
    setEditorContentState(content);
    const id = activeFileIdRef.current;
    if (id !== null && storageReadyRef.current) {
      void setFileContent(id, content).catch((error: unknown) => {
        reportError('Could not save the current file', error);
      });
    }
  }, [reportError]);

  const openSharedFile = useCallback(async (name: string, content: string): Promise<void> => {
    try {
      const existingFile = await findFileWithNameAndContent(filesRef.current, name, content);
      let id = existingFile?.id;
      if (id === undefined) {
        id = await createFile(name, nextFileOrder(filesRef.current), content);
        const currentFiles = await listFiles();
        filesRef.current = currentFiles;
        setFiles(currentFiles);
      }
      await activateFile(id);
      dismissToast(ERROR_TOAST_KEY);
    } catch (error) {
      reportError('Could not open the shared file', error);
    }
  }, [activateFile, reportError]);

  useEffect(() => {
    let active = true;
    void loadSamples()
      .then((loadedSamples) => {
        if (active) setSamples(loadedSamples);
      })
      .catch((error: unknown) => {
        if (active) reportError('Could not load sample scripts', error);
      })
      .finally(() => {
        if (active) setSamplesLoaded(true);
      });

    return () => {
      active = false;
    };
  }, [reportError]);

  useEffect(() => {
    setFileListChangeCallback((nextFiles) => {
      const nextFileIds = new Set(nextFiles.map((file) => file.id));
      for (const id of editorViewStatesRef.current.keys()) {
        if (!nextFileIds.has(id)) editorViewStatesRef.current.delete(id);
      }
      filesRef.current = nextFiles;
      setFiles(nextFiles);
    });
    setFileContentChangeCallback((changedFile) => {
      if (changedFile.id !== activeFileIdRef.current || changedFile.content === null) return;
      setEditorContentState(changedFile.content);
      void setEditorContent(changedFile.content, 'javascript').catch((error: unknown) => {
        reportError('Could not update the editor from another tab', error);
      });
    });

    const editorHost = editorHostRef.current;
    if (!editorHost) {
      throw new Error('Could not find the editor host element.');
    }

    let active = true;
    let stopSharing: (() => void) | undefined;
    void initializeEditor(editorHost, handleEditorContentChange)
      .then(async () => {
        if (!active) return;
        setEditorReady(true);
        await initializeFileStorage();
        if (!active) return;

        let currentFiles = await listFiles();

        if (currentFiles.length === 0) {
          await createFile(INITIAL_FILE_NAME, 0, INITIAL_FILE_CONTENT);
          currentFiles = await listFiles();
        }

        if (!active) return;
        filesRef.current = currentFiles;
        setFiles(currentFiles);
        storageReadyRef.current = true;
        setStorageReady(true);
        let savedFileId: FileId | undefined;
        try {
          savedFileId = readSavedActiveFileId();
        } catch (error) {
          reportError('Could not restore the active file', error);
        }
        const selectedId = currentFiles.find((file) => file.id === savedFileId)?.id
          ?? currentFiles[0]?.id;
        if (selectedId !== undefined) await activateFile(selectedId);
        if (!active) return;
        stopSharing = initializeSharing((result) => {
          if (result.status === 'failed') {
            reportError('Could not load the shared file', new Error(result.message));
            return;
          }
          void openSharedFile(result.name, result.content);
        });
        setSharingReady(true);
      })
      .catch((error: unknown) => {
        if (active) reportError('Could not initialize the playground', error);
      });

    return () => {
      active = false;
      stopSharing?.();
    };
  }, [activateFile, handleEditorContentChange, openSharedFile, reportError]);

  useEffect(() => {
    if (!sharingReady || activeFileId === null) return;
    const file = files.find((candidate) => candidate.id === activeFileId);
    if (file) updateSharedFile(file.name, editorContent);
  }, [activeFileId, editorContent, files, sharingReady]);

  useEffect(() => {
    if (!storageReady) return;
    if (activeFileId !== null && files.some((file) => file.id === activeFileId)) return;

    const nextFile = files[0];
    if (nextFile) {
      void activateFile(nextFile.id);
      return;
    }
    if (creatingInitialFileRef.current) return;

    creatingInitialFileRef.current = true;
    void createFile(INITIAL_FILE_NAME, 0, INITIAL_FILE_CONTENT)
      .then(async (id) => {
        const currentFiles = await listFiles();
        filesRef.current = currentFiles;
        setFiles(currentFiles);
        await activateFile(id);
      })
      .catch((error: unknown) => reportError('Could not create a replacement file', error))
      .finally(() => {
        creatingInitialFileRef.current = false;
      });
  }, [activeFileId, activateFile, files, reportError, storageReady]);

  async function createJavaScriptFile(): Promise<void> {
    const names = new Set(filesRef.current.map((file) => file.name));
    let name = 'Untitled.js';
    let suffix = 2;
    while (names.has(name)) {
      name = `Untitled (${suffix}).js`;
      suffix += 1;
    }

    try {
      const id = await createFile(name, nextFileOrder(filesRef.current), INITIAL_FILE_CONTENT);
      const currentFiles = await listFiles();
      filesRef.current = currentFiles;
      setFiles(currentFiles);
      await activateFile(id);
      dismissToast(ERROR_TOAST_KEY);
    } catch (error) {
      reportError('Could not create a JavaScript file', error);
    }
  }

  async function openSample(sample: SampleScript): Promise<void> {
    try {
      const existingFile = await findFileWithNameAndContent(
        filesRef.current,
        sample.name,
        sample.content,
      );
      if (existingFile) {
        await activateFile(existingFile.id);
      } else {
        const id = await createFile(
          sample.name,
          nextFileOrder(filesRef.current),
          sample.content,
        );
        const currentFiles = await listFiles();
        filesRef.current = currentFiles;
        setFiles(currentFiles);
        await activateFile(id);
      }
      dismissToast(ERROR_TOAST_KEY);
    } catch (error) {
      reportError('Could not open the sample', error);
    }
  }

  async function closeFile(id: FileId): Promise<void> {
    const currentFiles = filesRef.current;
    if (currentFiles.length <= 1) return;

    const index = currentFiles.findIndex((file) => file.id === id);
    if (id === activeFileIdRef.current) {
      const nextFile = currentFiles[index + 1] ?? currentFiles[index - 1];
      if (nextFile) void activateFile(nextFile.id);
    }
    try {
      await deleteFile(id);
      editorViewStatesRef.current.delete(id);
    } catch (error) {
      reportError('Could not close the file', error);
    }
  }

  async function finishRename(file: FileInfo): Promise<void> {
    const name = renamingValue.trim() || 'Untitled.js';
    setRenamingFileId(null);
    if (name === file.name) return;
    try {
      await renameFile(file.id, name, file.order);
      dismissToast(ERROR_TOAST_KEY);
    } catch (error) {
      reportError('Could not rename the file', error);
    }
  }

  async function moveFileTab(sourceId: FileId, target: TabDropTarget): Promise<void> {
    const reorderedFiles = [...filesRef.current];
    const sourceIndex = reorderedFiles.findIndex((file) => file.id === sourceId);
    const targetIndex = reorderedFiles.findIndex((file) => file.id === target.id);
    if (sourceIndex < 0 || targetIndex < 0) return;

    const [file] = reorderedFiles.splice(sourceIndex, 1);
    if (!file) return;
    const insertionIndex = targetIndex + (target.position === 'after' ? 1 : 0);
    reorderedFiles.splice(insertionIndex > sourceIndex ? insertionIndex - 1 : insertionIndex, 0, file);
    if (reorderedFiles.every((item, index) => item.id === filesRef.current[index]?.id)) return;

    try {
      await reorderFiles(reorderedFiles.map((item) => item.id));
      dismissToast(ERROR_TOAST_KEY);
    } catch (error) {
      reportError('Could not reorder the file tabs', error);
    }
  }

  function updateTabDropTarget(clientX: number): void {
    if (draggedFileIdRef.current === null) return;

    const tabElements = document.querySelectorAll<HTMLElement>('.tabs-row .bp6-tab[data-tab-id]');
    const targetElement = [...tabElements].find((element) => {
      const bounds = element.getBoundingClientRect();
      return clientX < bounds.left + bounds.width / 2;
    }) ?? tabElements.item(tabElements.length - 1);
    const targetId = targetElement?.dataset.tabId;
    const targetFile = filesRef.current.find((file) => String(file.id) === targetId);
    if (!targetFile) return;

    const bounds = targetElement.getBoundingClientRect();
    const position = clientX < bounds.left + bounds.width / 2 ? 'before' : 'after';
    const nextTarget = { id: targetFile.id, position } satisfies TabDropTarget;
    dropTargetRef.current = nextTarget;
    setDropTarget(nextTarget);
  }

  async function shareCurrentFile(): Promise<void> {
    const file = filesRef.current.find((candidate) => candidate.id === activeFileIdRef.current);
    if (!file) return;
    try {
      await share();
      dismissToast(ERROR_TOAST_KEY);
      showToast({
        message: 'Share link copied to the clipboard.',
        intent: Intent.SUCCESS,
        icon: 'clipboard',
        isCloseButtonShown: true,
        timeout: 3000,
      });
    } catch (error) {
      reportError('Could not create or copy a share link', error);
    }
  }

  return (
    <main className="playground bp6-dark">
      <div className="toolbar">
        <Navbar>
          <Navbar.Group align={Alignment.LEFT}>
            <Navbar.Heading className="toolbar-brand">
              <a href="https://kildom.github.io/qre/" target="_blank" rel="noreferrer" aria-label="Quick Regular Expressions website">
                <img src="./icon.svg" alt="" />
                <span>Quick Regular Expressions</span>
              </a>
            </Navbar.Heading>
            <Navbar.Divider />
            <PopoverNext
              placement="bottom"
              content={(
                <Menu large>
                  {samples.length > 0 ? samples.map((sample) => (
                    <MenuItem
                      key={sample.name}
                      text={sample.name}
                      icon="document"
                      label={sample.title}
                      onClick={() => void openSample(sample)}
                      disabled={!storageReady}
                    />
                  )) : (
                    <MenuItem
                      text={samplesLoaded ? 'Samples unavailable' : 'Loading samples...'}
                      disabled
                    />
                  )}
                </Menu>
              )}
            >
              <Button minimal text="Sample" icon="learning" rightIcon="caret-down" />
            </PopoverNext>
            <Button minimal icon="share" text="Share" onClick={() => void shareCurrentFile()} disabled={!activeFileId} />
          </Navbar.Group>
          <Navbar.Group align={Alignment.RIGHT}>
            <Button minimal icon="help" text="About" onClick={() => setIsAboutOpen(true)} />
          </Navbar.Group>
        </Navbar>
      </div>

      <div
        className="tabs-row"
        onDragOver={(event) => {
          if (draggedFileIdRef.current === null) return;
          event.preventDefault();
          if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
          updateTabDropTarget(event.clientX);
        }}
        onDrop={(event) => {
          if (draggedFileIdRef.current === null) return;
          event.preventDefault();
          updateTabDropTarget(event.clientX);
          const sourceId = draggedFileIdRef.current;
          const target = dropTargetRef.current;
          draggedFileIdRef.current = null;
          dropTargetRef.current = null;
          setDraggedFileId(null);
          setDropTarget(null);
          if (sourceId !== null && target !== null) void moveFileTab(sourceId, target);
        }}
      >
        <Tabs
          selectedTabId={activeFileId ?? undefined}
          large
          onChange={(id) => {
            if (typeof id === 'string' || typeof id === 'number') void activateFile(id);
          }}
        >
          {files.map((file) => (
            <Tab
              key={String(file.id)}
              id={file.id}
              className={[
                draggedFileId === file.id ? 'file-tab-dragging' : '',
                dropTarget?.id === file.id ? `file-tab-drop-${dropTarget.position}` : '',
              ].filter(Boolean).join(' ')}
              onDoubleClick={() => {
                setRenamingFileId(file.id);
                setRenamingValue(file.name);
              }}
              draggable={renamingFileId !== file.id}
              onDragStart={(event) => {
                if (renamingFileId === file.id) {
                  event.preventDefault();
                  return;
                }
                draggedFileIdRef.current = file.id;
                setDraggedFileId(file.id);
                if (event.dataTransfer) {
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('text/plain', JSON.stringify(file.id));
                }
              }}
              onDragEnd={() => {
                draggedFileIdRef.current = null;
                dropTargetRef.current = null;
                setDraggedFileId(null);
                setDropTarget(null);
              }}
            >
              {renamingFileId === file.id ? (
                <InputGroup
                  aria-label={`Rename ${file.name}`}
                  className="file-name-input"
                  autoFocus
                  value={renamingValue}
                  onChange={(event) => setRenamingValue(event.currentTarget.value)}
                  onBlur={() => void finishRename(file)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === 'Escape') {
                      event.preventDefault();
                      void finishRename(file);
                    }
                  }}
                />
              ) : (
                <span className="file-tab-title">
                  &nbsp;&nbsp;{file.name}
                  {files.length > 1 && (
                    <Icon
                      icon="small-cross"
                      className="close-icon"
                      aria-label={`Close ${file.name}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        void closeFile(file.id);
                      }}
                    />
                  )}
                </span>
              )}
            </Tab>
          ))}
        </Tabs>
        <Button
          className="add-file-button"
          minimal
          icon="add"
          text="Add"
          onClick={() => void createJavaScriptFile()}
          disabled={!storageReady}
        />
      </div>

      <div className="workspace">
        <section className="editor-panel" aria-label="JavaScript editor">
          <div className="editor-host" ref={editorHostRef} />
        </section>
        <section className="output-panel" aria-label="Sandbox output">
          <SandboxOutput
            code={editorContent}
            enabled={storageReady && editorReady && activeFileId !== null && activeFileId === displayedFileId}
            fileId={activeFileId}
            fileName={files.find((file) => file.id === activeFileId)?.name ?? INITIAL_FILE_NAME}
          />
        </section>
      </div>

      <Dialog
        title="About Quick Regular Expressions"
        icon="help"
        isOpen={isAboutOpen}
        onClose={() => setIsAboutOpen(false)}
      >
        <DialogBody>
          <p>
            The <b><i>Quick Regular Expressions</i></b> give a different approach to regular
            expression syntax, with a focus on readability and clearly visible structure.
          </p>
          <p>See the following pages to learn more:</p>
          <ul>
            <li><a href="https://kildom.github.io/qre/" target="_blank" rel="noreferrer">Website</a></li>
            <li><a href="https://kildom.github.io/qre/tutorial.html" target="_blank" rel="noreferrer">Tutorial</a></li>
            <li><a href="https://kildom.github.io/qre/docs.html" target="_blank" rel="noreferrer">Documentation</a></li>
            <li><a href="https://kildom.github.io/qre/cheat-sheet.html" target="_blank" rel="noreferrer">Cheat Sheet</a></li>
            <li><a href="https://github.com/kildom/qre/" target="_blank" rel="noreferrer">GitHub repository</a></li>
          </ul>
        </DialogBody>
        <DialogFooter actions={<Button intent="primary" text="Close" onClick={() => setIsAboutOpen(false)} />} />
      </Dialog>
    </main>
  );
}

async function findFileWithNameAndContent(
  currentFiles: readonly FileInfo[],
  name: string,
  content: string,
): Promise<FileInfo | undefined> {
  for (const file of currentFiles) {
    if (file.name === name && (await getFileContent(file.id)) === content) return file;
  }
  return undefined;
}

async function loadSamples(): Promise<SampleScript[]> {
  const response = await fetch(new URL('samples.html', window.document.baseURI));
  if (!response.ok) {
    throw new Error(`Request failed with status ${response.status}.`);
  }

  const html = await response.text();
  const document = new DOMParser().parseFromString(html, 'text/html');
  const scripts = Array.from(
    document.querySelectorAll<HTMLScriptElement>('script[data-file][title]'),
  );
  if (scripts.length === 0) {
    throw new Error('No sample scripts were found.');
  }

  return scripts.map((script) => {
    const name = script.dataset.file?.trim();
    const title = script.title.trim();
    if (!name || !title) {
      throw new Error('Each sample script must have a filename and title.');
    }
    return { name, title, content: script.textContent?.trim() ?? '' };
  });
}

function nextFileOrder(currentFiles: readonly FileInfo[]): number {
  return currentFiles.reduce((highest, file) => Math.max(highest, file.order), -1) + 1;
}

function readSavedActiveFileId(): FileId | undefined {
  const savedValue = window.sessionStorage.getItem(ACTIVE_FILE_ID_KEY);
  return savedValue === null ? undefined : parseSavedActiveFileId(savedValue);
}

function parseSavedActiveFileId(value: string): FileId {
  const id: unknown = JSON.parse(value);
  if (typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id))) return id;
  throw new Error('The saved active file ID is invalid.');
}

function errorToString(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

let toasterPromise: Promise<Toaster> | undefined;

function getToaster(): Promise<Toaster> {
  toasterPromise ??= OverlayToaster.createAsync({ position: 'top' }).catch((error: unknown) => {
    toasterPromise = undefined;
    throw error;
  });
  return toasterPromise;
}

function showToast(props: ToastProps, key?: string): void {
  void getToaster()
    .then((toaster) => toaster.show(props, key))
    .catch((error: unknown) => console.error('Could not display a notification.', error));
}

function dismissToast(key: string): void {
  if (!toasterPromise) return;
  void toasterPromise
    .then((toaster) => toaster.dismiss(key))
    .catch((error: unknown) => console.error('Could not dismiss a notification.', error));
}
