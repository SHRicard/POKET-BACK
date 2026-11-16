/* eslint-disable @typescript-eslint/require-await -- test doubles are async without awaiting */
import { JobQueue } from './job-queue';
import { withRetries } from './retry';

const flushPromises = () =>
  new Promise<void>((resolve) => setImmediate(resolve));

describe('JobQueue', () => {
  it('runs at most `concurrency` jobs at a time, in order', async () => {
    const queue = new JobQueue(1, () => undefined);
    const order: string[] = [];
    let releaseFirst: () => void = () => undefined;

    queue.enqueue('a', async () => {
      order.push('a:start');
      await new Promise<void>((resolve) => (releaseFirst = resolve));
      order.push('a:end');
    });
    queue.enqueue('b', async () => {
      order.push('b:start');
    });

    await flushPromises();
    expect(order).toEqual(['a:start']);

    releaseFirst();
    await flushPromises();
    expect(order).toEqual(['a:start', 'a:end', 'b:start']);
  });

  it('ignores a job whose key is already queued or running', async () => {
    const queue = new JobQueue(1, () => undefined);
    let runs = 0;
    const job = async () => {
      runs += 1;
    };

    expect(queue.enqueue('same', job)).toBe(true);
    expect(queue.enqueue('same', job)).toBe(false);
    await flushPromises();

    expect(runs).toBe(1);
    expect(queue.enqueue('same', job)).toBe(true);
  });

  it('reports a crashing job and keeps processing', async () => {
    const errors: string[] = [];
    const queue = new JobQueue(1, (key) => errors.push(key));
    let secondRan = false;

    queue.enqueue('bad', async () => {
      throw new Error('boom');
    });
    queue.enqueue('good', async () => {
      secondRan = true;
    });
    await flushPromises();
    await flushPromises();

    expect(errors).toEqual(['bad']);
    expect(secondRan).toBe(true);
  });
});

describe('withRetries', () => {
  const noSleep = () => Promise.resolve();

  it('retries until the task succeeds', async () => {
    let calls = 0;
    const result = await withRetries(
      async () => {
        calls += 1;
        if (calls < 3) throw new Error('transient');
        return 'ok';
      },
      { attempts: 3, baseDelayMs: 1, shouldRetry: () => true, sleep: noSleep },
    );

    expect(result).toBe('ok');
    expect(calls).toBe(3);
  });

  it('stops immediately on a non-retryable error', async () => {
    let calls = 0;
    const task = async () => {
      calls += 1;
      throw new Error('fatal');
    };

    await expect(
      withRetries(task, {
        attempts: 3,
        baseDelayMs: 1,
        shouldRetry: () => false,
        sleep: noSleep,
      }),
    ).rejects.toThrow('fatal');
    expect(calls).toBe(1);
  });

  it('gives up after the configured attempts with exponential backoff', async () => {
    const delays: number[] = [];
    const task = async () => {
      throw new Error('still failing');
    };

    await expect(
      withRetries(task, {
        attempts: 3,
        baseDelayMs: 100,
        shouldRetry: () => true,
        sleep: async (ms) => {
          delays.push(ms);
        },
      }),
    ).rejects.toThrow('still failing');
    expect(delays).toEqual([100, 200]);
  });
});
