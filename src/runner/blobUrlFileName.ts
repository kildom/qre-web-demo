const BLOB_URL_MAPPING_LIFETIME_MS = 60_000;

interface BlobUrlFileName {
  fileName: string;
  expiresAt: number;
}

const blobUrlFileNames = new Map<string, BlobUrlFileName>();
let cleanupTimer: ReturnType<typeof setTimeout> | undefined;

export function registerBlobUrlFileName(blobUrl: string, fileName: string): void {
  if (!blobUrl.startsWith('blob:')) return;

  blobUrlFileNames.set(blobUrl, {
    fileName,
    expiresAt: Date.now() + BLOB_URL_MAPPING_LIFETIME_MS,
  });
  scheduleCleanup();
}

export function replaceKnownBlobUrlsInHTML(html: string): string {
  if (!html.includes('blob:')) return html;

  removeExpiredMappings();
  const matchingMappings = [...blobUrlFileNames.entries()]
    .filter(([blobUrl]) => html.includes(blobUrl));
  if (matchingMappings.length === 0) return html;

  const fileNamesByUrl = new Map(matchingMappings);
  const blobUrlPattern = new RegExp(matchingMappings
    .map(([blobUrl]) => escapeRegExp(blobUrl))
    .sort((left, right) => right.length - left.length)
    .join('|'), 'g');

  return html.replace(blobUrlPattern, (blobUrl) => escapeHTML(fileNamesByUrl.get(blobUrl)!.fileName));
}

function scheduleCleanup(): void {
  if (cleanupTimer !== undefined) clearTimeout(cleanupTimer);

  let nextExpiration = Infinity;
  for (const mapping of blobUrlFileNames.values()) {
    nextExpiration = Math.min(nextExpiration, mapping.expiresAt);
  }
  if (nextExpiration === Infinity) {
    cleanupTimer = undefined;
    return;
  }

  cleanupTimer = setTimeout(() => {
    cleanupTimer = undefined;
    removeExpiredMappings();
  }, Math.max(0, nextExpiration - Date.now()));
  if (typeof cleanupTimer === 'object' && 'unref' in cleanupTimer) {
    cleanupTimer.unref();
  }
}

function removeExpiredMappings(): void {
  const now = Date.now();
  for (const [blobUrl, mapping] of blobUrlFileNames) {
    if (mapping.expiresAt <= now) blobUrlFileNames.delete(blobUrl);
  }
  scheduleCleanup();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function escapeHTML(text: string): string {
  return text.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]!);
}
