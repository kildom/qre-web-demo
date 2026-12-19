import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sandboxWorkerServer = vi.hoisted(() => ({
  showHTML: vi.fn(async (_htmlFragment: string) => {}),
  clearOutput: vi.fn(async () => {}),
}));

vi.mock('../sandbox/sandboxWorkerServer.ts', () => sandboxWorkerServer);

vi.mock('../qre/qreSources.ts', () => ({
  getNames: () => [
    'qre', 'qre@latest', 'qre@0.2.6', 'qre@0.2.5', 'qre@0.2.4', 'qre@v0.3.0-beta', 'con-reg-exp@0.2.6',
  ],
  getSource: vi.fn((moduleName: string) => {
    const version = moduleName === 'qre@0.2.5'
      ? '0.2.5'
      : moduleName === 'qre@0.2.4'
        ? '0.2.4'
      : moduleName === 'qre@v0.3.0-beta'
        ? '0.3.0-beta'
        : '0.2.6';
    return `export default { version: ${JSON.stringify(version)} };`;
  }),
  getBrowserSource: vi.fn((moduleName: string) => [
    `globalThis.__qreBrowserLoadCount = (globalThis.__qreBrowserLoadCount || 0) + 1;`,
    `var qre = { version: ${JSON.stringify(moduleName)} };`,
  ].join('\n')),
}));

import { getBrowserSource, getSource } from '../qre/qreSources.ts';
import { run } from './runner.ts';

describe('QRE runner', () => {
  let createObjectUrlDescriptor: PropertyDescriptor | undefined;
  let revokeObjectUrlDescriptor: PropertyDescriptor | undefined;
  let createdBlobs: Blob[];
  let runScript: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    createdBlobs = [];
    runScript = vi.fn();
    sandboxWorkerServer.showHTML.mockClear();
    vi.stubGlobal('__QRE_RUN_AS_SCRIPT__', runScript);
    Reflect.deleteProperty(globalThis, '__qreBrowserLoadCount');
    Reflect.deleteProperty(globalThis, '__qreModuleVersion');
    createObjectUrlDescriptor = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    revokeObjectUrlDescriptor = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    restoreProperty(URL, 'createObjectURL', createObjectUrlDescriptor);
    restoreProperty(URL, 'revokeObjectURL', revokeObjectUrlDescriptor);
    Reflect.deleteProperty(globalThis, '__qreBrowserLoadCount');
    Reflect.deleteProperty(globalThis, '__qreModuleVersion');
  });

  it('injects and caches the default QRE browser source for script runs', async () => {
    await run('console.log(qre.version);', 'runner-test.js');
    await run('console.log(qre.version);', 'runner-test.js');

    expect(getBrowserSource).toHaveBeenCalledWith('qre');
    expect(Reflect.get(globalThis, '__qreBrowserLoadCount')).toBe(1);
    expect(runScript).toHaveBeenNthCalledWith(1, 'console.log(qre.version);', expect.objectContaining({
      qre: { version: 'qre' },
      console: expect.objectContaining({ log: expect.any(Function) }),
    }));
    expect(runScript).toHaveBeenCalledTimes(2);
  });

  it('selects script QRE source from the leading version comment', async () => {
    await run('/* QRE version: 0.2.6 */\nconsole.log(qre.version);', 'runner-test.js');

    expect(getBrowserSource).toHaveBeenCalledWith('qre@0.2.6');
    expect(runScript).toHaveBeenCalledWith('/* QRE version: 0.2.6 */\nconsole.log(qre.version);', expect.objectContaining({
      qre: { version: 'qre@0.2.6' },
      console: expect.objectContaining({ log: expect.any(Function) }),
    }));
  });

  it('renders script execution exceptions with their stack and resolves', async () => {
    const error = new Error('script execution failed');
    runScript.mockImplementation(() => {
      throw error;
    });

    await expect(run('throw new Error("script execution failed");', 'runner-test.js')).resolves.toBeUndefined();

    expect(sandboxWorkerServer.showHTML).toHaveBeenCalledWith(expect.stringContaining('script&nbsp;execution&nbsp;failed'));
    expect(sandboxWorkerServer.showHTML).toHaveBeenCalledWith(expect.stringContaining('at&nbsp;'));
  });

  it('rejects an import whose explicit QRE version conflicts with the leading comment', async () => {
    await expect(run('/* QRE version: 0.2.5 */\nimport qre from `qre@0.2.6`;', 'runner-test.js'))
      .rejects.toThrow('does not match the imported module');

    expect(getSource).toHaveBeenCalledWith('qre@0.2.5');
    expect(getSource).toHaveBeenCalledWith('qre@0.2.6');
  });

  it('rejects a latest import when its resolved source conflicts with the comment version', async () => {
    await expect(run("/* ver 0.3.0-beta */ import qre from 'qre@latest';", 'runner-test.js'))
      .rejects.toThrow('does not match the imported module');

    expect(getSource).toHaveBeenCalledWith('qre@v0.3.0-beta');
    expect(getSource).toHaveBeenCalledWith('qre@latest');
  });

  it('uses the comment version for an unversioned import and reuses its URL', async () => {
    const qreSource = 'export default { version: "0.3.0-beta" };';
    const qreUrl = toDataUrl(qreSource);
    const runSource = `let console = globalThis.__QRE_FAKE_CONSOLE__;/* ver 0.3.0-beta */ import qre from ${JSON.stringify(qreUrl)};\nglobalThis.__qreModuleVersion = qre.version;`;
    const runUrl = toDataUrl(runSource);
    const createObjectUrl = vi.fn((blob: Blob | MediaSource) => {
      if (!(blob instanceof Blob)) throw new Error('Expected Blob URLs for runner resources.');
      createdBlobs.push(blob);
      return createdBlobs.length === 1 ? qreUrl : runUrl;
    });
    const revokeObjectUrl = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectUrl });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectUrl });

    const code = '/* ver 0.3.0-beta */ import qre from "qre";\nglobalThis.__qreModuleVersion = qre.version;';
    await run(code, 'runner-test.js');
    await run(code, 'runner-test.js');

    expect(createObjectUrl).toHaveBeenCalledTimes(3);
    expect(getSource).toHaveBeenCalledWith('qre@v0.3.0-beta');
    expect(await readBlobText(createdBlobs[1]!)).toBe(runSource);
    expect(await readBlobText(createdBlobs[2]!)).toBe(runSource);
    expect(runSource.split('\n')).toHaveLength(code.split('\n').length);
    expect(Reflect.get(globalThis, '__qreModuleVersion')).toBe('0.3.0-beta');
    expect(revokeObjectUrl).toHaveBeenCalledTimes(2);
  });

  it('renders module evaluation exceptions with their stack and resolves', async () => {
    const qreUrl = toDataUrl('export default { version: "0.2.6" };');
    const runUrl = toDataUrl('throw new Error("module execution failed");');
    let createCount = 0;
    const createObjectUrl = vi.fn(() => ++createCount === 1 ? qreUrl : runUrl);
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectUrl });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });

    await expect(run('import qre from "qre"; throw new Error("module execution failed");', 'runner-test.js'))
      .resolves.toBeUndefined();

    expect(sandboxWorkerServer.showHTML).toHaveBeenCalledWith(expect.stringContaining('module&nbsp;execution&nbsp;failed'));
    expect(sandboxWorkerServer.showHTML).toHaveBeenCalledWith(expect.stringContaining('at&nbsp;'));
  });

  it('serializes module runs so each execution keeps its own fake console', async () => {
    const qreUrl = toDataUrl('export default { version: "0.2.4" };');
    const runSource1 = `let console = globalThis.__QRE_FAKE_CONSOLE__;import qre from ${JSON.stringify(qreUrl)}; console.log("first");`;
    const runSource2 = `let console = globalThis.__QRE_FAKE_CONSOLE__;import qre from ${JSON.stringify(qreUrl)}; console.log("second");`;
    const runUrl1 = toDataUrl(runSource1);
    const runUrl2 = toDataUrl(runSource2);
    let createCount = 0;
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => [qreUrl, runUrl1, runUrl2][createCount++]),
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await Promise.all([
      run('import qre from "qre@0.2.4"; console.log("first");', 'first.js'),
      run('import qre from "qre@0.2.4"; console.log("second");', 'second.js'),
    ]);

    expect(sandboxWorkerServer.showHTML).toHaveBeenCalledWith(expect.stringContaining('first'));
    expect(sandboxWorkerServer.showHTML).toHaveBeenCalledWith(expect.stringContaining('second'));
  });

  it('refuses to execute without the sandbox script runner', async () => {
    vi.stubGlobal('__QRE_RUN_AS_SCRIPT__', undefined);

    await expect(run('console.log("unsafe");', 'runner-test.js')).rejects.toThrow('outside sandbox worker');
    expect(getBrowserSource).not.toHaveBeenCalled();
  });
});

function toDataUrl(source: string): string {
  return `data:text/javascript;charset=utf-8,${encodeURIComponent(source)}`;
}

async function readBlobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(String(reader.result)));
    reader.addEventListener('error', () => reject(reader.error));
    reader.readAsText(blob);
  });
}

function restoreProperty(target: object, property: PropertyKey, descriptor: PropertyDescriptor | undefined): void {
  if (descriptor) {
    Object.defineProperty(target, property, descriptor);
  } else {
    Reflect.deleteProperty(target, property);
  }
}
