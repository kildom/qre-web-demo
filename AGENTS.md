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
- `frame.html` is the sandbox iframe entry point; `src/frame.ts` provides its RPC code.
- `src/worker.ts` is the entry point for the worker used by that iframe to run client code.

Vite emits `frame.html` as a self-contained document with its script and styles inlined, and `worker.js` as a standalone build output with no imports. The worker source is embedded in the frame as `workerSource` and logged by `src/frame.ts`; both `/frame.html` and `/worker.js` are served by the dev server. The frame's `run` RPC currently logs its arguments; `src/worker.ts` hosts the compression RPC functions.

## File storage

- The standalone IndexedDB module is `src/storage/fileStorage.ts`.
- It uses the `qre-web-demo-storage` IndexedDB database with ordered file records.
- Cross-tab updates are signaled through `BroadcastChannel`; there is no polling/version record.
- The module exposes one replaceable callback for file-list changes, one for the currently watched file's content, and only one watched file at a time.
- Files have stable IDs; names are unrestricted and may be duplicated. Each file has a numeric `order`; listings are sorted by it. Creation and rename set the order, and order changes trigger the file-list callback.
- It opens the database once and keeps it open for the page lifetime.

## Editor

- The standalone test editor is `src/editor/editor.ts`; it is a singleton textarea implementation to be replaced by standalone Monaco later.
- Its asynchronous API initializes with an element and content-change callback, and sets content with a `javascript` or `typescript` language ID.

## Compression

- String compression helpers are in `src/compression/stringCompression.ts`.
- They use fflate's DEFLATE format and the QRE dictionary copied from the old worker for compatibility.
- `src/compression/str77.ts` provides synchronous string-level compression and decompression with a supplied dictionary. Variable-length literals end with form feed (`\f`); backreferences reference prior dictionary/output data without overlap.

## QRE release registry

- `scripts/qre-update.ts` builds supported QRE release tags and generates `src/qre/versions.ts`; run it explicitly with `npm run qre-update -- [remote]`.
- The updater uses a temporary work directory under the ignored project `temp/` directory. It is intentionally not part of the build because processing release tags can take a while.
- The generated module exports `modules` (specifier-to-index mappings), `esm`, `browser`, and `declaration`.
- The arrays are ordered from higher to lower versions and compressed separately with `str77`; ESM uses the previous ESM item as its dictionary, starting empty. Browser and declaration arrays use the first ESM item as the initial dictionary, then the previous item in their own array.
- `src/qre/qreSources.ts` resolves a module alias to its ESM/browser source or declaration and caches sequential decompression results.

## RPC

- The message-based async RPC transport is `src/rpc/messageRpc.ts`; use it for worker and sandbox messaging. Its envelope is validated with Zod schemas in `src/rpc/messageRpcSchema.ts`.
- `MessageRpc.dispose()` rejects pending calls and prevents further use when an endpoint is torn down.
- Worker RPC arguments and results are declared in `src/worker/workerRpcSchema.ts`; TypeScript types are inferred from those Zod schemas.
- The sandbox `run` RPC arguments and result are declared in `src/sandbox/sandboxRpcSchema.ts`.
- The page-side worker client is `src/worker/workerClient.ts`; endpoints call `MessageRpc.init` with expected registrations, and the class signals readiness when they are registered.
- The editor preview provides worker-backed Compress/Decompress buttons and a compressed-text box.

## Sandbox experiment

- `src/sandbox/sandbox.ts` loads the standalone `frame.html` and creates a blob URL for an `allow-scripts` iframe.
- The module is a singleton: it creates and retains one frame blob URL, exposes `initializeSandbox()`, `reloadSandbox()`, and the `run(code, type)` RPC function.
- Reload navigates the current iframe to an empty blob, removes it, and creates a fresh iframe using the original blob URL and a new `MessageRpc` instance.
- The frame's `run` RPC currently logs its arguments; user-code execution is not implemented yet.
- Vite serves and builds the complete frame document for both development and production.
- `src/sandbox/SandboxExperiment.tsx` provides the Reload-button UI experiment.

## Tests and commands

- Application and test source lives in `src/` as TypeScript/TSX; unit tests use Vitest with the jsdom environment.
- `npm run dev` starts the Vite development server.
- `npm run typecheck` checks TypeScript types.
- `npm run build` type-checks and creates the production build.
- `npm test` runs the unit tests.

## Maintaining this guide

- When adding a feature or module, or making another significant architectural, behavioral, or workflow change, update `AGENTS.md` to document the relevant design and usage.
