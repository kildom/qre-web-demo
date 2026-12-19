import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerBlobUrlFileName, replaceKnownBlobUrlsInHTML } from './blobUrlFileName.ts';

describe('blob URL file names', () => {
  afterEach(() => vi.useRealTimers());

  it('escapes mapped file names in HTML and forgets entries after one minute', () => {
    vi.useFakeTimers();
    const blobUrl = 'blob:null/blob-file-name-expiry-test';
    registerBlobUrlFileName(blobUrl, '<example&>.js');

    expect(replaceKnownBlobUrlsInHTML(`<pre>${blobUrl}</pre>`))
      .toBe('<pre>&lt;example&amp;&gt;.js</pre>');
    vi.advanceTimersByTime(59_999);
    expect(replaceKnownBlobUrlsInHTML(blobUrl)).toBe('&lt;example&amp;&gt;.js');

    vi.advanceTimersByTime(1);
    expect(replaceKnownBlobUrlsInHTML(blobUrl)).toBe(blobUrl);
  });
});
