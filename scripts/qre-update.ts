import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compress as compressStr77, decompress as decompressStr77 } from '../src/compression/str77.ts';

const DEFAULT_REMOTE = 'https://github.com/kildom/qre.git';
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tempRoot = join(projectRoot, 'temp');
const outputPath = join(projectRoot, 'src', 'qre', 'versions.ts');
const publicOutputDirectory = join(projectRoot, 'public');
const iconOutputPath = join(publicOutputDirectory, 'icon.svg');
const samplesOutputPath = join(publicOutputDirectory, 'samples.html');
const DAY_IN_SECONDS = 24 * 60 * 60;
const CHANNEL_ORDER: Record<Channel, number> = { alpha: 0, beta: 1, latest: 2 };

type Channel = 'alpha' | 'beta' | 'latest';
type ModuleName = 'qre' | 'con-reg-exp';
const MODULE_NAMES: readonly ModuleName[] = ['qre', 'con-reg-exp'];

interface VersionTag {
  tag: string;
  timestamp: number;
  major: number;
  minor: number;
  patch: number;
  channel: Channel;
  updateIndex: number;
}

interface VersionEntry extends VersionTag {
  moduleName: ModuleName;
  esm: string;
  browser: string;
  declaration: string;
}

interface ImportData {
  modules: Record<string, number>;
  esm: string[];
  browser: string[];
  declaration: string[];
}

export interface SampleSource {
  fileName: string;
  source: string;
}

export function parseVersionTag(tag: string, timestamp: number): VersionTag | null {
  const match = /^v(\d+)\.(\d+)\.(\d+)(?:-(alpha|beta)\.(\d+))?$/.exec(tag);
  if (!match || match[1] === undefined || match[2] === undefined || match[3] === undefined) return null;

  const channel = match[4] === 'alpha' || match[4] === 'beta' ? match[4] : 'latest';
  return {
    tag,
    timestamp,
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    channel,
    updateIndex: match[5] === undefined ? 0 : Number(match[5]),
  };
}

function compareVersion(left: VersionTag, right: VersionTag): number {
  return left.major - right.major || left.minor - right.minor || left.patch - right.patch;
}

function compareRelease(left: VersionTag, right: VersionTag): number {
  return compareVersion(left, right) || left.updateIndex - right.updateIndex;
}

function compareIconVersion(left: VersionTag, right: VersionTag): number {
  return compareVersion(left, right) ||
    CHANNEL_ORDER[left.channel] - CHANNEL_ORDER[right.channel] ||
    left.updateIndex - right.updateIndex;
}

export function shouldReplaceIcon(current: VersionTag | null, candidate: VersionTag): boolean {
  return current === null || compareIconVersion(candidate, current) > 0;
}

function escapeHtmlAttribute(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function formatSamplesHtml(samples: readonly SampleSource[]): string {
  if (samples.length === 0) throw new Error('No sample scripts were found in docs/samples.');

  const scripts = samples.map(({ fileName, source }) => {
    const firstLine = source.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0]?.trim() ?? '';
    const title = /^\/\/\s*(.+)$/.exec(firstLine)?.[1]?.trim();
    if (!title) throw new Error(`Sample ${fileName} must start with a title comment.`);

    const dataFile = fileName.replace(/^\d+\./, '').replace(/\.mjs$/i, '.js');
    return `<script type="module" data-file="${escapeHtmlAttribute(dataFile)}" title="${escapeHtmlAttribute(title)}">\n${source.trimEnd()}\n</script>`;
  });

  return `<html>\n${scripts.join('\n\n')}\n</html>\n`;
}

function compareTagOrder(left: VersionTag, right: VersionTag): number {
  return compareVersion(right, left) ||
    CHANNEL_ORDER[right.channel] - CHANNEL_ORDER[left.channel] ||
    right.updateIndex - left.updateIndex ||
    right.tag.localeCompare(left.tag);
}

function latestByVersion<T extends VersionTag>(tags: readonly T[]): T | null {
  let latest: T | null = null;
  for (const tag of tags) {
    if (!latest || compareRelease(tag, latest) > 0) latest = tag;
  }
  return latest;
}

export function highestStableTag(tags: readonly VersionTag[]): VersionTag | null {
  return latestByVersion(tags.filter((tag) => tag.channel === 'latest'));
}

export function filterVersionTags(tags: readonly VersionTag[], now = Date.now()): VersionTag[] {
  const latestStableByMajor = new Map<number, VersionTag>();
  for (const tag of tags) {
    if (tag.channel !== 'latest') continue;
    const latest = latestStableByMajor.get(tag.major);
    if (!latest || compareVersion(tag, latest) > 0) latestStableByMajor.set(tag.major, tag);
  }

  const sixMonthsAgo = now / 1000 - (365.25 / 2) * DAY_IN_SECONDS;
  const fiveYearsAgo = now / 1000 - 5 * 365.25 * DAY_IN_SECONDS;
  return tags.filter((tag) => {
    if (tag.channel !== 'latest') return tag.timestamp >= sixMonthsAgo;
    return tag.timestamp >= fiveYearsAgo || latestStableByMajor.get(tag.major)?.tag === tag.tag;
  });
}

function addVersionAliases(modules: Record<string, number>, moduleName: ModuleName, specifier: string, tagIndex: number): void {
  modules[`${moduleName}@v${specifier}`] = tagIndex;
  modules[`${moduleName}@${specifier}`] = tagIndex;
}

export function buildImportData(entries: readonly VersionEntry[]): ImportData {
  const orderedEntries = [...entries].sort(compareTagOrder);
  const modules: Record<string, number> = {};
  const esm = compressStrings(orderedEntries.map((entry) => entry.esm), 'esm');
  const firstEsm = orderedEntries[0]?.esm ?? '';
  const browser = compressStrings(orderedEntries.map((entry) => entry.browser), 'browser', firstEsm);
  const declaration = compressStrings(orderedEntries.map((entry) => entry.declaration), 'declaration', firstEsm);
  const indexByTag = new Map(orderedEntries.map((entry, index) => [entry.tag, index]));
  const add = (specifier: string, tag: VersionEntry): void => {
    const index = indexByTag.get(tag.tag);
    if (index === undefined) throw new Error(`Missing ESM index for ${tag.tag}`);
    modules[specifier] = index;
  };
  const addVersion = (specifier: string, tag: VersionEntry): void => {
    const index = indexByTag.get(tag.tag);
    if (index === undefined) throw new Error(`Missing ESM index for ${tag.tag}`);
    addVersionAliases(modules, tag.moduleName, specifier, index);
  };
  const stableTags = orderedEntries.filter((entry) => entry.channel === 'latest');
  const latestStable = latestByVersion(stableTags);

  if (latestStable) {
    add(latestStable.moduleName, latestStable);
    add(`${latestStable.moduleName}@latest`, latestStable);
  }

  const stableByMajor = new Map<number, VersionEntry>();
  const stableByMinor = new Map<string, VersionEntry>();
  for (const tag of stableTags) {
    addVersion(`${tag.major}.${tag.minor}.${tag.patch}`, tag);
    if (!stableByMajor.has(tag.major) || compareVersion(tag, stableByMajor.get(tag.major)!) > 0) {
      stableByMajor.set(tag.major, tag);
    }
    const minorKey = `${tag.major}.${tag.minor}`;
    if (!stableByMinor.has(minorKey) || compareVersion(tag, stableByMinor.get(minorKey)!) > 0) {
      stableByMinor.set(minorKey, tag);
    }
  }
  for (const [major, tag] of stableByMajor) addVersion(String(major), tag);
  for (const [minor, tag] of stableByMinor) addVersion(minor, tag);

  for (const channel of ['alpha', 'beta'] as const) {
    const channelTags = orderedEntries.filter((entry) => entry.channel === channel);
    const latestChannel = latestByVersion(channelTags);
    if (latestChannel) add(`${latestChannel.moduleName}@${channel}`, latestChannel);

    const byMajor = new Map<number, VersionEntry>();
    const byMinor = new Map<string, VersionEntry>();
    const byVersion = new Map<string, VersionEntry>();
    for (const tag of channelTags) {
      const minorKey = `${tag.major}.${tag.minor}`;
      const versionKey = `${minorKey}.${tag.patch}`;
      if (!byMajor.has(tag.major) || compareRelease(tag, byMajor.get(tag.major)!) > 0) byMajor.set(tag.major, tag);
      if (!byMinor.has(minorKey) || compareRelease(tag, byMinor.get(minorKey)!) > 0) byMinor.set(minorKey, tag);
      if (!byVersion.has(versionKey) || compareRelease(tag, byVersion.get(versionKey)!) > 0) byVersion.set(versionKey, tag);
    }
    for (const [major, tag] of byMajor) addVersion(`${major}-${channel}`, tag);
    for (const [minor, tag] of byMinor) addVersion(`${minor}-${channel}`, tag);
    for (const [version, tag] of byVersion) addVersion(`${version}-${channel}`, tag);
  }

  return { modules, esm, browser, declaration };
}

export function formatVersionsModule(data: ImportData): string {
  return [
    `export const modules = ${JSON.stringify(data.modules, null, 2)} as const;`,
    `export const esm = ${JSON.stringify(data.esm, null, 2)} as const;`,
    `export const browser = ${JSON.stringify(data.browser, null, 2)} as const;`,
    `export const declaration = ${JSON.stringify(data.declaration, null, 2)} as const;`,
    '',
  ].join('\n');
}

function compressStrings(
  values: readonly string[],
  field: 'esm' | 'browser' | 'declaration',
  initialDictionary = '',
): string[] {
  const compressed: string[] = [];
  let dictionary = initialDictionary;
  for (const value of values) {
    compressed.push(compressStr77(dictionary, value));
    dictionary = value;
  }

  dictionary = initialDictionary;
  for (let index = 0; index < values.length; index += 1) {
    const original = values[index];
    const encoded = compressed[index];
    if (original === undefined || encoded === undefined) {
      throw new Error(`Missing ${field} value at index ${index} during str77 verification`);
    }
    const decoded = decompressStr77(dictionary, encoded);
    if (decoded !== original) throw new Error(`str77 ${field} verification failed at index ${index}`);
    dictionary = original;
  }

  return compressed;
}

export function formatTagSummary(entries: readonly VersionEntry[], data: ImportData): string {
  const lines = ['Tag summary (ESM + browser + declaration, UTF-8 sizes):'];
  const orderedEntries = [...entries].sort(compareTagOrder);

  for (const [index, entry] of orderedEntries.entries()) {
    const compressedEsm = data.esm[index];
    const compressedBrowser = data.browser[index];
    const compressedDeclaration = data.declaration[index];
    if (compressedEsm === undefined || compressedBrowser === undefined || compressedDeclaration === undefined) {
      throw new Error(`Missing compressed data for ${entry.tag}`);
    }

    const importNames = Object.entries(data.modules)
      .filter(([, codeIndex]) => codeIndex === index)
      .map(([name]) => name)
      .sort((left, right) => left.localeCompare(right));
    const originalBytes = Buffer.byteLength(entry.esm, 'utf8') +
      Buffer.byteLength(entry.browser, 'utf8') +
      Buffer.byteLength(entry.declaration, 'utf8');
    const compressedBytes = Buffer.byteLength(compressedEsm, 'utf8') +
      Buffer.byteLength(compressedBrowser, 'utf8') +
      Buffer.byteLength(compressedDeclaration, 'utf8');

    lines.push(
      `- ${entry.tag} | imports: ${importNames.join(', ')} | original: ${(originalBytes / 1024).toFixed(2)} KB | compressed: ${(compressedBytes / 1024).toFixed(2)} KB`,
    );
  }

  return lines.join('\n');
}

interface RunOptions {
  capture?: boolean;
}

function runCommand(command: string, args: string[], cwd: string, { capture = false }: RunOptions = {}): Promise<string> {
  return new Promise<string>((resolveCommand, rejectCommand) => {
    const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] as const });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
      if (!capture) process.stdout.write(chunk);
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
      if (!capture) process.stderr.write(chunk);
    });
    child.on('error', rejectCommand);
    child.on('close', (code, signal) => {
      if (code === 0) {
        resolveCommand(stdout);
        return;
      }
      const details = [stderr.trim(), stdout.trim()].filter(Boolean).join('\n');
      const reason = details || `process exited with ${signal ? `signal ${signal}` : `code ${code}`}`;
      rejectCommand(new Error(`${command} ${args.join(' ')} failed: ${reason}`));
    });
  });
}

async function readTags(repositoryPath: string): Promise<VersionTag[]> {
  const output = await runCommand(
    'git',
    ['for-each-ref', '--format=%(refname:short)%09%(creatordate:unix)', 'refs/tags'],
    repositoryPath,
    { capture: true },
  );
  return output
    .split('\n')
    .filter(Boolean)
    .flatMap((line) => {
      const [tag, rawTimestamp] = line.split('\t');
      if (tag === undefined || rawTimestamp === undefined) throw new Error(`Invalid git tag metadata: ${line}`);
      const timestamp = Number(rawTimestamp);
      if (!Number.isFinite(timestamp)) throw new Error(`Invalid tag date for ${tag}: ${rawTimestamp}`);
      const parsed = parseVersionTag(tag, timestamp);
      return parsed ? [parsed] : [];
    });
}

async function readSampleSources(repositoryPath: string): Promise<SampleSource[]> {
  const samplesDirectory = join(repositoryPath, 'docs', 'samples');
  const fileNames = (await readdir(samplesDirectory, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith('.mjs'))
    .map((entry) => entry.name)
    .sort((left, right) => left.localeCompare(right));
  if (fileNames.length === 0) throw new Error(`No .mjs sample files found in ${samplesDirectory}`);

  return Promise.all(fileNames.map(async (fileName) => ({
    fileName,
    source: await readFile(join(samplesDirectory, fileName), 'utf8'),
  })));
}

async function writeSamplesFromTag(repositoryPath: string, tag: VersionTag): Promise<void> {
  await runCommand('git', ['checkout', '--detach', tag.tag], repositoryPath);
  const samples = await readSampleSources(repositoryPath);
  await mkdir(publicOutputDirectory, { recursive: true });
  await writeFile(samplesOutputPath, formatSamplesHtml(samples), 'utf8');
  console.log(`Wrote ${samples.length} sample scripts from ${tag.tag} to ${samplesOutputPath}`);
}

async function readPackageModuleName(repositoryPath: string): Promise<ModuleName | null> {
  const packageJson: unknown = JSON.parse(await readFile(join(repositoryPath, 'package.json'), 'utf8'));
  if (typeof packageJson !== 'object' || packageJson === null || !('name' in packageJson)) return null;
  if (typeof packageJson.name !== 'string') return null;

  const packageBaseName = packageJson.name.split('/').at(-1);
  return packageBaseName === 'qre' || packageBaseName === 'con-reg-exp' ? packageBaseName : null;
}

function isMissingFileError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

async function copyIconIfPreferred(repositoryPath: string, tag: VersionTag, current: VersionTag | null): Promise<VersionTag | null> {
  let icon: Buffer;
  try {
    icon = await readFile(join(repositoryPath, 'docs', 'icon.svg'));
  } catch (error) {
    if (isMissingFileError(error)) return current;
    throw error;
  }

  if (!shouldReplaceIcon(current, tag)) return current;

  await mkdir(publicOutputDirectory, { recursive: true });
  await writeFile(iconOutputPath, icon);
  console.log(`Copied icon from ${tag.tag} to ${iconOutputPath}`);
  return tag;
}

async function readBuiltModule(repositoryPath: string): Promise<{ moduleName: ModuleName; esm: string }> {
  const esmPath = join(repositoryPath, 'dist', 'esm');
  for (const moduleName of MODULE_NAMES) {
    try {
      return { moduleName, esm: await readFile(join(esmPath, `${moduleName}.mjs`), 'utf8') };
    } catch (error) {
      if (!isMissingFileError(error)) throw error;
    }
  }
  throw new Error(`Could not find ${MODULE_NAMES.map((name) => `dist/esm/${name}.mjs`).join(' or ')}`);
}

async function readBrowserModule(repositoryPath: string, moduleName: ModuleName): Promise<string> {
  const browserPath = join(repositoryPath, 'dist', 'browser');
  try {
    return await readFile(join(browserPath, `${moduleName}.js`), 'utf8');
  } catch (error) {
    if (!isMissingFileError(error)) throw error;
    throw new Error(`Could not find dist/browser/${moduleName}.js`);
  }
}

async function readDeclaration(repositoryPath: string, moduleName: ModuleName): Promise<string> {
  const esmPath = join(repositoryPath, 'dist', 'esm');
  for (const extension of ['d.ts', 'd.mts']) {
    try {
      return await readFile(join(esmPath, `${moduleName}.${extension}`), 'utf8');
    } catch (error) {
      if (!isMissingFileError(error)) throw error;
    }
  }
  throw new Error(`Could not find a declaration file for ${moduleName} in dist/esm`);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function processTag(
  repositoryPath: string,
  tag: VersionTag,
  currentIconVersion: VersionTag | null,
): Promise<{ entry: VersionEntry; iconVersion: VersionTag | null }> {
  let moduleName: ModuleName = 'qre';
  try {
    await runCommand('git', ['checkout', '--detach', tag.tag], repositoryPath);
  } catch (error) {
    const message = errorMessage(error);
    console.warn(`Warning: failed to process ${tag.tag}: ${message}`);
    return {
      entry: {
        ...tag,
        moduleName,
        esm: `export {}; throw new Error(${JSON.stringify(message)});`,
        browser: `throw new Error(${JSON.stringify(message)});`,
        declaration: 'export {};',
      },
      iconVersion: currentIconVersion,
    };
  }

  const iconVersion = await copyIconIfPreferred(repositoryPath, tag, currentIconVersion);
  try {
    moduleName = (await readPackageModuleName(repositoryPath)) ?? moduleName;
    await rm(join(repositoryPath, 'node_modules'), { recursive: true, force: true });
    await runCommand('npm', ['ci'], repositoryPath);
    await rm(join(repositoryPath, 'dist'), { recursive: true, force: true });
    await runCommand('npm', ['run', 'build'], repositoryPath);

    const builtModule = await readBuiltModule(repositoryPath);
    moduleName = builtModule.moduleName;
    return {
      entry: {
        ...tag,
        moduleName,
        esm: builtModule.esm,
        browser: await readBrowserModule(repositoryPath, moduleName),
        declaration: await readDeclaration(repositoryPath, moduleName),
      },
      iconVersion,
    };
  } catch (error) {
    const message = errorMessage(error);
    console.warn(`Warning: failed to process ${tag.tag}: ${message}`);
    return {
      entry: {
        ...tag,
        moduleName,
        esm: `export {}; throw new Error(${JSON.stringify(message)});`,
        browser: `throw new Error(${JSON.stringify(message)});`,
        declaration: 'export {};',
      },
      iconVersion,
    };
  }
}

async function main(): Promise<void> {
  if (process.argv.length > 3) throw new Error('Usage: npm run qre-update -- [remote]');
  const remote = process.argv[2] ?? DEFAULT_REMOTE;
  await mkdir(tempRoot, { recursive: true });
  const workDirectory = await mkdtemp(join(tempRoot, 'qre-update-'));
  const repositoryPath = join(workDirectory, 'repo');

  try {
    await runCommand('git', ['clone', '--no-checkout', '--', remote, repositoryPath], projectRoot);
    const tags = await readTags(repositoryPath);
    const candidates = filterVersionTags(tags);
    if (candidates.length === 0) throw new Error('No supported version tags found in the repository.');
    const sampleTag = highestStableTag(tags);
    if (!sampleTag) throw new Error('No stable version tag found for sample scripts.');
    await writeSamplesFromTag(repositoryPath, sampleTag);

    candidates.sort(compareTagOrder);

    const entries: VersionEntry[] = [];
    let iconVersion: VersionTag | null = null;
    for (const tag of candidates) {
      const processedTag = await processTag(repositoryPath, tag, iconVersion);
      entries.push(processedTag.entry);
      iconVersion = processedTag.iconVersion;
    }

    const importData = buildImportData(entries);
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, formatVersionsModule(importData), 'utf8');
    console.log(`Wrote ${entries.length} QRE versions to ${outputPath}`);
    console.log(iconVersion ? `Icon source version tag: ${iconVersion.tag}` : 'No icon source found in release tags.');
    console.log(formatTagSummary(entries, importData));
  } finally {
    await rm(workDirectory, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(`qre-update failed: ${errorMessage(error)}`);
    process.exitCode = 1;
  });
}
