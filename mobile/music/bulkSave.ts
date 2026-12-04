/**
 * Saves a long list in batches, without stopping at the first error: a batch
 * that fails is tried again (a dropped database connection, the API waking
 * up) and, if it keeps failing, split in halves until the song that the API
 * refuses is found. That song is reported and the rest is saved.
 */
export interface BulkSaveResult {
  created: number;
  skipped: number;
  failed: { title: string; error: unknown }[];
}

export interface BulkSaveOptions<T> {
  batchSize: number;
  send: (batch: T[]) => Promise<{ created: number; skipped: string[] }>;
  titleOf: (item: T) => string;
  /** Errors that no retry fixes for any song (logged out, no permission): stop. */
  isFatal?: (error: unknown) => boolean;
  onProgress?: (done: number, total: number) => void;
  /** Tries per batch before splitting it. */
  attempts?: number;
  wait?: (ms: number) => Promise<void>;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function saveInBatches<T>(items: T[], options: BulkSaveOptions<T>): Promise<BulkSaveResult> {
  const { batchSize, send, titleOf, isFatal = () => false, onProgress, attempts = 3, wait = sleep } = options;
  const result: BulkSaveResult = { created: 0, skipped: 0, failed: [] };
  let done = 0;

  const save = async (batch: T[]): Promise<void> => {
    let lastError: unknown;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        const response = await send(batch);
        result.created += response.created;
        result.skipped += response.skipped.length;
        done += batch.length;
        onProgress?.(done, items.length);
        return;
      } catch (error) {
        if (isFatal(error)) throw error;
        lastError = error;
        if (attempt < attempts) await wait(1500 * attempt);
      }
    }
    if (batch.length === 1) {
      result.failed.push({ title: titleOf(batch[0]), error: lastError });
      done += 1;
      onProgress?.(done, items.length);
      return;
    }
    const half = Math.ceil(batch.length / 2);
    await save(batch.slice(0, half));
    await save(batch.slice(half));
  };

  for (let start = 0; start < items.length; start += batchSize) {
    await save(items.slice(start, start + batchSize));
  }
  return result;
}
