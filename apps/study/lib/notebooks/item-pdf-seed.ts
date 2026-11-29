// A `pdf` page opened from the Notes list (`/notebook/?id=`) must still start from its file: a
// generated or Canvas PDF page has no ink yet, so without this the board opened one blank page.
import type { WhiteboardDocument, WhiteboardStorage } from '@repo/whiteboard-core';
import type { Page } from '@/lib/api/types';

import { useCallback, useState } from 'react';

import { getItem } from '@/lib/api/endpoints';

type Seed = (storage: WhiteboardStorage) => Promise<WhiteboardDocument | null>;
type Restore = (storage: WhiteboardStorage, assetId: string) => Promise<void>;

/** True for a page whose content is a file item's PDF (not a typed / handwritten note). */
export const isItemPdfPage = (page: Pick<Page, 'kind' | 'itemId'> | null | undefined): boolean =>
  Boolean(page && page.kind === 'pdf' && page.itemId);

/**
 * Seed (and restore) for a `pdf` page: the item's file is downloaded with a fresh signed link (the
 * cached one may have expired) and rendered into board pages. `null` callbacks when the page is not
 * a file-backed PDF page.
 */
export function useItemPdfSeed(page: Pick<Page, 'id' | 'kind' | 'itemId' | 'title'> | null): {
  seed: Seed | undefined;
  restore: Restore | undefined;
  progress: string | null;
} {
  const [progress, setProgress] = useState<string | null>(null);
  const itemId = isItemPdfPage(page) ? (page?.itemId ?? null) : null;
  const pageId = page?.id ?? '';
  const title = page?.title ?? '';

  const fileOf = useCallback(async (): Promise<{ url: string; name: string } | null> => {
    if (!itemId) return null;
    const item = await getItem(itemId);

    return item.file?.url ? { url: item.file.url, name: item.title } : null;
  }, [itemId]);

  const seed = useCallback<Seed>(
    async (storage) => {
      const file = await fileOf();

      if (!file) return null;
      setProgress('Downloading PDF…');
      const { buildPdfNotebookDocument } = await import('@/lib/notebooks/pdf-import');

      return buildPdfNotebookDocument({
        pageId,
        title,
        fileUrl: file.url,
        fileName: file.name,
        storage,
        onProgress: (value) => setProgress(`Rendering PDF ${Math.round(value * 100)}%`),
      });
    },
    [fileOf, pageId, title],
  );

  const restore = useCallback<Restore>(
    async (storage, assetId) => {
      const file = await fileOf();

      if (!file) return;
      setProgress('Downloading PDF…');
      const { restorePdfAsset } = await import('@/lib/notebooks/pdf-import');

      await restorePdfAsset({
        assetId,
        fileUrl: file.url,
        fileName: file.name,
        storage,
        onProgress: (value) => setProgress(`Rendering PDF ${Math.round(value * 100)}%`),
      });
    },
    [fileOf],
  );

  return itemId ? { seed, restore, progress } : { seed: undefined, restore: undefined, progress: null };
}
