import { getBrowserSource, getNames, getSource } from '../qre/qreSources.ts';
import { clearOutput, showHTML } from '../sandbox/sandboxWorkerServer.ts';
import { registerBlobUrlFileName } from './blobUrlFileName.ts';
import { createConsoleWrapper, renderErrorHTML, type FakeConsole } from './consoleWrapper.ts';

declare global {
  var __QRE_RUN_AS_SCRIPT__: (
    code: string,
    args: Record<string, unknown>,
  ) => unknown;
  var __QRE_FAKE_CONSOLE__: FakeConsole;
  var __QRE_WORKER_SOURCE_URL__: string | undefined;
}

const moduleNames = getNames();
const moduleNamePattern = moduleNames.map(escapeRegExp).join('|');
const importFromRegExp = new RegExp(`\\bfrom\\s+([\\x27\\x22\\x60])(${moduleNamePattern})\\1`);
const versionNames = [...new Set(moduleNames.flatMap(getVersionName).filter((name) => name !== undefined))];
const versionPattern = versionNames
  .sort((left, right) => right.length - left.length)
  .map(escapeRegExp)
  .join('|');
const versionInCommentRegExp = new RegExp(
  `(?:^|[^\\w.-])v?(${versionPattern})(?![\\w.-])`,
  'i',
);
const versionMarkerRegExp = /\bver(?:sion)?\w*\b/i;

const moduleUrlCache = new Map<string, string>();
const qreCache = new Map<string, unknown>();
let moduleExecutionQueue: Promise<void> = Promise.resolve();

export async function run(code: string, fileName: string): Promise<void> {
  if (typeof globalThis.__QRE_RUN_AS_SCRIPT__ !== 'function') {
    throw new Error('Cannot execute code outside sandbox worker!');
  }
  if (globalThis.__QRE_WORKER_SOURCE_URL__) {
    registerBlobUrlFileName(globalThis.__QRE_WORKER_SOURCE_URL__, '[internal]/sandboxWorker.js');
  }

  const importMatch = importFromRegExp.exec(code);
  const version = getVersionComment(code);
  if (importMatch) {
    const importedModuleName = importMatch[2];
    if (!importedModuleName) throw new Error('Could not determine the imported QRE module.');
    validateModuleVersion(importedModuleName, version);
    const moduleName = version !== undefined && getVersionName(importedModuleName) === undefined
      ? getModuleNameForVersion(version, importedModuleName)
      : importedModuleName;
    const fakeConsole = createConsoleWrapper(showHTML, clearOutput);
    await runModuleWithConsole(
      fakeConsole,
      () => runModule(code, fileName, importMatch, importedModuleName, moduleName),
    );
    return;
  }

  const moduleName = version === undefined ? 'qre' : getModuleNameForVersion(version);
  const browserSource = getBrowserSource(moduleName);
  if (browserSource === undefined) {
    throw new Error(`QRE browser source is unavailable for ${moduleName}.`);
  }

  let qre = qreCache.get(browserSource);
  if (!qreCache.has(browserSource)) {
    qre = new Function(`${browserSource};\nreturn qre;`)();
    qreCache.set(browserSource, qre);
  }
  try {
    await globalThis.__QRE_RUN_AS_SCRIPT__(code, { qre, console: createConsoleWrapper(showHTML, clearOutput) });
  } catch (error) {
    await showHTML(renderErrorHTML(error));
  }
}

function runModuleWithConsole(fakeConsole: FakeConsole, execute: () => Promise<void>): Promise<void> {
  const execution = moduleExecutionQueue.then(async () => {
    globalThis.__QRE_FAKE_CONSOLE__ = fakeConsole;
    try {
      await execute();
    } finally {
      Reflect.deleteProperty(globalThis, '__QRE_FAKE_CONSOLE__');
    }
  });
  moduleExecutionQueue = execution.then(() => undefined, () => undefined);
  return execution;
}

async function runModule(
  code: string,
  fileName: string,
  match: RegExpExecArray,
  importedModuleName: string,
  sourceModuleName: string,
): Promise<void> {
  const moduleSource = getSource(sourceModuleName);
  if (moduleSource === undefined) {
    throw new Error(`QRE module source is unavailable for ${sourceModuleName}.`);
  }

  let moduleUrl = moduleUrlCache.get(moduleSource);
  if (moduleUrl === undefined) {
    moduleUrl = URL.createObjectURL(new Blob([moduleSource], { type: 'text/javascript' }));
    moduleUrlCache.set(moduleSource, moduleUrl);
  }
  registerBlobUrlFileName(moduleUrl, `[internal]/qre/${sourceModuleName}.js`);

  const importStart = match.index + match[0].indexOf(importedModuleName);
  const rewrittenCode = 'let console = globalThis.__QRE_FAKE_CONSOLE__;'
    + code.slice(0, importStart)
    + moduleUrl
    + code.slice(importStart + importedModuleName.length);
  const runUrl = URL.createObjectURL(new Blob([rewrittenCode], { type: 'text/javascript' }));
  registerBlobUrlFileName(runUrl, fileName);
  try {
    await import(runUrl);
  } catch (error) {
    await showHTML(renderErrorHTML(error));
  } finally {
    URL.revokeObjectURL(runUrl);
  }
}

function validateModuleVersion(moduleName: string, version: string | undefined): void {
  if (version === undefined || getVersionName(moduleName) === undefined) return;

  const versionModuleName = findModuleNameForVersion(version, moduleName);
  if (!versionModuleName || getSource(versionModuleName) !== getSource(moduleName)) {
    throw new Error(
      `The QRE version in the code comment (${version}) does not match the imported module (${moduleName}).`,
    );
  }
}

function getVersionComment(code: string): string | undefined {
  const commentMatch = /^\s*(\/\*[\s\S]*?\*\/|\/\/[^\r\n]*)/.exec(code);
  const comment = commentMatch?.[1];
  if (!commentMatch || comment === undefined) return undefined;

  const marker = versionMarkerRegExp.exec(comment);
  if (!marker) return undefined;

  const version = versionInCommentRegExp.exec(comment.slice(marker.index + marker[0].length))?.[1];
  if (version === undefined) {
    throw new Error('The QRE version comment does not contain a supported version.');
  }
  return version.replace(/^v/i, '');
}

function getModuleNameForVersion(version: string, preferredModule?: string): string {
  const moduleName = findModuleNameForVersion(version, preferredModule);
  if (moduleName === undefined) {
    throw new Error(`QRE source is unavailable for version ${version}.`);
  }
  return moduleName;
}

function findModuleNameForVersion(version: string, preferredModule?: string): string | undefined {
  const matchingNames = moduleNames.filter((name) => getVersionName(name) === version);
  const preferredPackage = preferredModule?.startsWith('con-reg-exp@') ? 'con-reg-exp' : 'qre';
  return matchingNames.find((name) => name.startsWith(`${preferredPackage}@`)) ?? matchingNames[0];
}

function getVersionName(moduleName: string): string | undefined {
  const separatorIndex = moduleName.lastIndexOf('@');
  if (separatorIndex < 0) return undefined;
  return moduleName.slice(separatorIndex + 1).replace(/^v/i, '');
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
