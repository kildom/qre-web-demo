import 'fake-indexeddb/auto';
import { BroadcastChannel as NodeBroadcastChannel } from 'node:worker_threads';
import { describe, expect, it, vi } from 'vitest';
import type { FileInfo, WatchedFileContent } from './fileStorage.ts';

vi.stubGlobal('BroadcastChannel', NodeBroadcastChannel);

describe('file storage', () => {
  it('stores unrestricted names and synchronizes watched content across tabs', async () => {
    const firstTab = await import('./fileStorage.ts');
    const firstTabListChanges: FileInfo[][] = [];
    const firstTabContentChanges: WatchedFileContent[] = [];
    let replacedListCallbackCount = 0;
    let replacedContentCallbackCount = 0;

    firstTab.setFileListChangeCallback(() => replacedListCallbackCount++);
    firstTab.setFileListChangeCallback((files) => firstTabListChanges.push([...files]));
    firstTab.setFileContentChangeCallback(() => replacedContentCallbackCount++);
    firstTab.setFileContentChangeCallback((file) => firstTabContentChanges.push(file));
    await firstTab.initializeFileStorage();

    const firstId = await firstTab.createFile('folder/name with spaces', 1, 'initial');
    const duplicateNameId = await firstTab.createFile('folder/name with spaces', 2, 'second');
    const emptyNameId = await firstTab.createFile('', 3, 'empty name');

    const initialFiles = await firstTab.listFiles();
    expect(initialFiles).toHaveLength(3);
    expect(initialFiles.map((file) => file.order)).toEqual([1, 2, 3]);
    expect(firstTabListChanges).toHaveLength(3);
    expect(firstTabListChanges.at(-1)?.filter((file) => file.name === 'folder/name with spaces')).toHaveLength(2);
    expect(firstTabListChanges.at(-1)?.some((file) => file.id === emptyNameId && file.name === '')).toBe(true);
    expect(duplicateNameId).not.toBe(firstId);

    await firstTab.reorderFiles([duplicateNameId, firstId]);
    const reorderedFiles = await firstTab.listFiles();
    expect(reorderedFiles.map((file) => file.id)).toEqual([duplicateNameId, firstId, emptyNameId]);
    expect(reorderedFiles.map((file) => file.order)).toEqual([0, 1, 2]);
    await expect(firstTab.reorderFiles([firstId, firstId])).rejects.toThrow('must be unique');

    await firstTab.setWatchedFile(firstId);
    expect(firstTabContentChanges.at(-1)).toMatchObject({ id: firstId, content: 'initial' });
    expect(replacedListCallbackCount).toBe(0);
    expect(replacedContentCallbackCount).toBe(0);

    await firstTab.setFileContent(firstId, 'updated locally');
    expect(firstTabContentChanges.at(-1)?.content).toBe('updated locally');
    const contentChangeCount = firstTabContentChanges.length;
    await firstTab.setFileContent(firstId, 'updated locally');
    expect(firstTabContentChanges).toHaveLength(contentChangeCount);

    await firstTab.renameFile(firstId, '', 4);
    expect(await firstTab.getFileContent(firstId)).toBe('updated locally');
    expect(firstTabListChanges.at(-1)?.find((file) => file.id === firstId)?.name).toBe('');
    expect(firstTabContentChanges).toHaveLength(contentChangeCount);
    const listChangeCount = firstTabListChanges.length;
    await firstTab.renameFile(firstId, '', 5);
    expect(firstTabListChanges).toHaveLength(listChangeCount + 1);
    expect(firstTabListChanges.at(-1)?.find((file) => file.id === firstId)?.order).toBe(5);

    await firstTab.setWatchedFile(duplicateNameId);
    expect(firstTabContentChanges.at(-1)).toMatchObject({ id: duplicateNameId, content: 'second' });
    const switchedContentChangeCount = firstTabContentChanges.length;
    await firstTab.setFileContent(firstId, 'unwatched file update');
    expect(firstTabContentChanges).toHaveLength(switchedContentChangeCount);

    vi.resetModules();
    const secondTab = await import('./fileStorage.ts');
    const secondTabListChanges: FileInfo[][] = [];
    const secondTabContentChanges: WatchedFileContent[] = [];
    secondTab.setFileListChangeCallback((files) => secondTabListChanges.push([...files]));
    secondTab.setFileContentChangeCallback((file) => secondTabContentChanges.push(file));
    await secondTab.initializeFileStorage();
    await secondTab.setWatchedFile(firstId);
    secondTabContentChanges.length = 0;

    await firstTab.setFileContent(firstId, 'updated in another tab');
    await vi.waitFor(() => {
      expect(secondTabContentChanges.at(-1)?.content).toBe('updated in another tab');
    });

    await firstTab.renameFile(firstId, '', 6);
    await vi.waitFor(() => {
      expect(secondTabListChanges.at(-1)?.find((file) => file.id === firstId)?.order).toBe(6);
    });
    expect(secondTabContentChanges).toHaveLength(1);

    await firstTab.renameFile(firstId, 'renamed from another tab', 7);
    await vi.waitFor(() => {
      expect(secondTabListChanges.at(-1)?.find((file) => file.id === firstId)?.name)
        .toBe('renamed from another tab');
    });
    expect(secondTabContentChanges).toHaveLength(1);

    await firstTab.reorderFiles([duplicateNameId, emptyNameId, firstId]);
    await vi.waitFor(() => {
      expect(secondTabListChanges.at(-1)?.map((file) => file.id))
        .toEqual([duplicateNameId, emptyNameId, firstId]);
    });

    await firstTab.deleteFile(firstId);
    await vi.waitFor(() => {
      expect(secondTabContentChanges.at(-1)?.content).toBeNull();
      expect(secondTabListChanges.at(-1)?.some((file) => file.id === firstId)).toBe(false);
    });

    await expect(firstTab.setFileContent(firstId, 'missing')).rejects.toThrow('does not exist');
    await firstTab.setWatchedFile(null);
    expect(await firstTab.getFileContent(duplicateNameId)).toBe('second');
  });
});
