import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { saveInBatches } from '@/music/bulkSave';

const titles = (count: number) => Array.from({ length: count }, (_, index) => `Hino ${index + 1}`);
const noWait = async () => {};

describe('saveInBatches', () => {
  it('sends batches and adds up the results', async () => {
    const sent: number[] = [];
    const progress: number[] = [];
    const result = await saveInBatches(titles(7), {
      batchSize: 3,
      titleOf: (title) => title,
      send: async (batch) => {
        sent.push(batch.length);
        return { created: batch.length - 1, skipped: [batch[0]] };
      },
      onProgress: (done) => progress.push(done),
      wait: noWait,
    });

    assert.deepEqual(sent, [3, 3, 1]);
    assert.deepEqual(progress, [3, 6, 7]);
    assert.deepEqual(result, { created: 4, skipped: 3, failed: [] });
  });

  it('tries a batch again after a passing error', async () => {
    let calls = 0;
    const result = await saveInBatches(titles(2), {
      batchSize: 25,
      titleOf: (title) => title,
      send: async (batch) => {
        calls += 1;
        if (calls === 1) throw new Error('connection terminated');
        return { created: batch.length, skipped: [] };
      },
      wait: noWait,
    });

    assert.equal(calls, 2);
    assert.deepEqual(result, { created: 2, skipped: 0, failed: [] });
  });

  it('finds the song the API refuses and saves the others', async () => {
    const result = await saveInBatches(titles(10), {
      batchSize: 10,
      titleOf: (title) => title,
      send: async (batch) => {
        if (batch.includes('Hino 7')) throw new Error('500');
        return { created: batch.length, skipped: [] };
      },
      wait: noWait,
    });

    assert.equal(result.created, 9);
    assert.deepEqual(result.failed.map((item) => item.title), ['Hino 7']);
  });

  it('stops on errors no retry can fix', async () => {
    let calls = 0;
    await assert.rejects(
      saveInBatches(titles(30), {
        batchSize: 10,
        titleOf: (title) => title,
        send: async () => {
          calls += 1;
          throw new Error('401');
        },
        isFatal: () => true,
        wait: noWait,
      }),
    );
    assert.equal(calls, 1);
  });
});
