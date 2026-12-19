# QRE Web Demo

This is a new implementation of the Quick Regular Expressions (QRE) web playground. QRE is a more readable syntax for writing JavaScript regular expressions. The playground will let users edit and run scripts that use that syntax.

## Existing demo

The original project is at `/home/dok/my/qre-web-demo-old/`. Consult it for product behavior and existing QRE-related functionality when needed. This project is a fresh implementation; do not carry over the old custom esbuild build or its WebAssembly JavaScript engine.

## Technology and direction

- Use React and Blueprint.js, keeping their versions current.
- Use Vite for development and builds.
- Keep the application modular.
- The future editor will use the standalone `monaco-editor` package directly, not `@monaco-editor/react`.
- The future JavaScript sandbox will run in an iframe, with a worker in the iframe for executing user code. Do not implement the previous custom WebAssembly JavaScript engine.

## Entry points

- `index.html` and `src/main.tsx` are the main page entry point (HTML, TypeScript, and CSS).
- `frame.html` is the sandbox iframe entry point; `src/sandbox/sandboxMain.ts` provides its RPC code.
- `src/worker/helperWorker.ts` is the module-worker entry point for page compression and decompression.
- `src/sandbox/sandboxWorker.ts` is the sandbox execution worker entry point, bundled as a standalone script for the iframe.

Vite handles the helper worker as a normal module worker. It builds the sandbox worker as a self-contained ES module without external imports and embeds its source through the `__QRE_WORKER_SOURCE__` definition in the self-contained `frame.html`; the worker bootstrap loads the source from a blob URL, and the dev server generates the frame on request.

## File storage

- The standalone IndexedDB module is `src/storage/fileStorage.ts`.
- It uses the `qre-web-demo-storage` IndexedDB database with ordered file records.
- Cross-tab updates are signaled through `BroadcastChannel`; there is no polling/version record.
- The module exposes one replaceable callback for file-list changes, one for the currently watched file's content, and only one watched file at a time. `reorderFiles` updates tab order transactionally and publishes one file-list change.
- Files have stable IDs; names are unrestricted and may be duplicated. Each file has a numeric `order`; listings are sorted by it. Creation and rename set the order, and order changes trigger the file-list callback.
- It opens the database once and keeps it open for the page lifetime.
- The playground in `src/App.tsx` uses this module for its JavaScript file tabs. It watches only the active file and applies same-file content changes from other browser tabs to Monaco.

## Editor

- `src/editor/editor.ts` owns a singleton standalone Monaco editor for the page.
- Its asynchronous API initializes with an element and content-change callback, and sets content with a language parameter. JavaScript is currently the only supported language; other values log an error and fall back to JavaScript.
- The playground keeps Monaco in the `vs-dark` theme and persists edits through `fileStorage.ts`.
- `src/editor/qreLanguage.ts` registers a standalone Monaco semantic-token provider for JavaScript and TypeScript; it highlights QRE 0.3.0 beta tagged templates (`qre`, `qre.cached`, and `qre.lazy`), directives, and pattern tokens. The editor imports Monaco's semantic-token rendering contributions and enables `semanticHighlighting.enabled` because standalone Monaco themes disable semantic highlighting by default. The provider uses the current `monaco-editor/editor/editor.api.js` namespace and is disposed through its returned registration handle.
- Vite bundles Monaco's editor worker and TypeScript language worker; the latter provides the JavaScript language service.

## Compression

- String compression helpers are in `src/compression/stringCompression.ts`.
- They use fflate's DEFLATE format and the QRE dictionaries copied from the old worker for compatibility. New share links use dictionary version 3; decompression accepts versions 2 and 3 through the helper-worker RPC.
- `src/compression/str77.ts` provides synchronous string-level compression and decompression with a supplied dictionary. Variable-length literals end with form feed (`\f`); backreferences reference prior dictionary/output data without overlap.

## QRE release registry

- `scripts/qre-update.ts` builds supported QRE release tags and generates `src/qre/versions.ts`; run it explicitly with `npm run qre-update -- [remote]`.
- The updater uses a temporary work directory under the ignored project `temp/` directory. It is intentionally not part of the build because processing release tags can take a while.
- After checking out each release tag, it copies `docs/icon.svg` to `public/icon.svg` when present, creating `public/` if needed. The first available icon replaces any existing file; later icons replace it only when their version is newer, using `latest` > `beta` > `alpha` for equal numeric versions. The updater reports the final icon source version tag.
- It also checks out the highest stable version tag and generates `public/samples.html` from its `docs/samples/*.mjs` files. The first-line comment supplies each sample title; the `.mjs` filename becomes a `.js` `data-file` value after removing any leading numeric prefix and period.
- The generated module exports `modules` (specifier-to-index mappings), `esm`, `browser`, and `declaration`.
- The arrays are ordered from higher to lower versions and compressed separately with `str77`; ESM uses the previous ESM item as its dictionary, starting empty. Browser and declaration arrays use the first ESM item as the initial dictionary, then the previous item in their own array.
- `src/qre/qreSources.ts` resolves a module alias to its ESM/browser source or declaration and caches sequential decompression results.

## RPC

- The message-based async RPC transport is `src/rpc/messageRpc.ts`; use it for worker and sandbox messaging. Its envelope is validated with Zod schemas in `src/rpc/messageRpcSchema.ts`.
- `MessageRpc.dispose()` rejects pending calls and prevents further use when an endpoint is torn down.
- Helper-worker RPC arguments and results are declared in `src/worker/helperWorkerRpcSchema.ts`; sandbox-worker RPC arguments and results are declared in `src/sandbox/sandboxWorkerRpcSchema.ts`.
- The sandbox `run` and `terminate` RPC arguments and results are declared in `src/sandbox/sandboxRpcSchema.ts`.
- The page-side helper-worker client is `src/worker/helperWorkerClient.ts`; the iframe's sandbox-worker client is `src/sandbox/sandboxWorkerClient.ts`.
- `src/sandbox/sandboxWorkerRpc.ts` owns the sandbox worker RPC transport; `sandboxWorkerServer.ts` exposes `showHTML`, which the runner calls directly.
- Worker endpoints call `MessageRpc.init` with expected registrations, and the class signals readiness when they are registered.
- The helper worker provides compression and decompression used by share links.
- `src/sharing/fileSharing.ts` manages version-3 (`#3`) share fragments, serializes filename and content with a null separator, and owns compression/decompression state, hash-change handling, and clipboard sharing. Decompression results are delivered through its initialization callback; the playground in `src/App.tsx` persists and opens received files.

## Sandbox experiment

- `src/sandbox/sandboxClient.ts` loads the standalone `frame.html` and creates a blob URL for an `allow-scripts` iframe.
- The module is a singleton: it creates and retains one frame blob URL, exposes `initializeSandbox()`, `reloadSandbox()`, `run(code)`, and `terminateSandbox()`.
- The sandbox worker client creates and retains one bootstrap blob URL for the lifetime of the frame. It can terminate the worker; the frame must be reloaded before another run can create a worker.
- Reload navigates the current iframe to an empty blob, removes it, and creates a fresh iframe using the original blob URL and a new `MessageRpc` instance.
- The page-side sandbox client reloads the iframe before the 201st execution since the previous reload; every successful reload resets this execution count.
- `src/sandbox/SandboxOutput.tsx` debounces edits and limits each execution to five seconds. The app waits for the selected file's content to load before enabling execution. The output tracks stable file IDs and reloads the iframe before running a different file, while edits and renames of the same file reuse the worker. If newer code is waiting when a run times out, it reloads the iframe and runs only the latest source; otherwise it terminates the worker and preserves existing frame output. A later run reloads the iframe before execution. This limits cross-file message observation but does not isolate successive runs of the same file; untrusted code may observe later same-file run messages.
- The frame status line below the logs shows an animated running state, a terminated state, or elapsed completion time. `src/sandbox/sandboxMain.ts` updates it through `src/sandbox/sandboxOutput.ts` and exposes worker termination over iframe RPC.
- The sandbox worker executes user code without adding source lines, preserving user-code error line numbers. The active file name is passed with the source through sandbox RPC. `src/runner/blobUrlFileName.ts` maps execution and internal blob URLs to file names for rendered logs and retains mappings for up to one minute after URL revocation. `src/runner/consoleWrapper.ts` captures console calls with `@steve02081504/virtual-console` without forwarding entries to the browser console, converts each entry with `toHtml()`, and sends it to the frame without method labels. Normal output is white, warnings are yellow, and errors/assertions are red. `console.clear()` clears the frame output through the worker RPC; runtime errors are also forwarded to the frame for display.
- `src/sandbox/sandboxOutput.ts` appends console and error HTML to the frame, clears previous run logs without removing status, and scrolls to the newest output. `src/sandbox/sandbox.css` styles the output and status line for the dark frame theme.
- Vite serves and builds the complete frame document for both development and production.
- `src/sandbox/SandboxOutput.tsx` initializes the iframe and runs the active file after edits. `src/sandbox/SandboxExperiment.tsx` remains a separate Reload-button experiment.

## Playground UI

- `src/App.tsx` provides the Blueprint toolbar, JavaScript file tabs, About dialog, and editor/output split view. New creates a JavaScript file; the Sample menu loads scripts from `public/samples.html`, using each script's `data-file` and `title` attributes.
- Files are initialized from IndexedDB, created and saved through `fileStorage.ts`, and synchronized by its BroadcastChannel callbacks. Tab names can be edited by double-clicking, and tabs can be reordered by dragging.
- Monaco view state (cursor, selection, and scroll position) is saved by stable file ID when switching tabs and restored when returning to a file. Switching tabs focuses the editor; closing a file discards its saved view state.
- The active file ID is stored in per-window `sessionStorage` and restored on reload when the file still exists. Active-tab selection is not synchronized between browser windows.
- User-facing success and error messages use Blueprint toasts with automatic timeouts and close buttons rather than persistent bars below the tabs.
- Share links use `src/sharing/fileSharing.ts` to encode the active filename and source into a version-3 URL fragment, replace browser history while updates are compressed, and copy the current URL. Opening or pasting a version-2 or version-3 shared URL loads the file into storage; malformed and unsupported links are shown as error toasts.
- `src/styles.css` styles the dark Blueprint shell and side-by-side workspace. The Monaco editor and sandbox output use dark themes.

## Tests and commands

- Application and test source lives in `src/` as TypeScript/TSX; unit tests use Vitest with the jsdom environment.
- `npm run dev` starts the Vite development server.
- `npm run typecheck` checks TypeScript types.
- `npm run build` type-checks and creates the production build.
- `npm test` runs the unit tests.
- The GitHub Pages workflow runs `npm run qre-update`, typechecking, and tests before the production build, then publishes `dist`. Its Vite base path comes from the Pages configuration so project and custom-domain sites work.

## Maintaining this guide

- When adding a feature or module, or making another significant architectural, behavioral, or workflow change, update `AGENTS.md` to document the relevant design and usage.
