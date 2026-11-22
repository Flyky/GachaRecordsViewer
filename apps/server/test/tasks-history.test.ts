import { expect, it } from 'vitest';
import type { OperationJob } from '@gacha/contracts';
import { ownedTaskQueue } from '../src/tasks.js';

const job = (id: string): OperationJob => ({ id, status: 'queued', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), finishedAt: null, code: null });
it('notifies history once for a cancelled queued task without running it', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; }), finished: { owner: string; job: OperationJob }[] = [], ran: string[] = [];
  const queue = ownedTaskQueue<OperationJob, object>(async (owner) => { ran.push(owner); await gate; }, Date.now,
    async (owner, value) => { finished.push({ owner, job: value }); });
  try {
    queue.create('a', job('first'), {}); queue.create('b', job('second'), {});
    expect(queue.cancel('b')).toMatchObject({ status: 'cancelled', code: 'OPERATION_CANCELLED' }); queue.cancel('b');
    await expect.poll(() => finished.filter((row) => row.owner === 'b').length).toBe(1);
    release(); await expect.poll(() => finished.length).toBe(2);
    expect(ran).toEqual(['a']); expect(finished.find((row) => row.owner === 'a')?.job.status).toBe('completed');
  } finally { release(); await queue.close(); }
});
it('finishes both running and queued tasks on shutdown before returning, with no automatic re-execution', async () => {
  const finished: OperationJob[] = [], ran: string[] = [];
  const queue = ownedTaskQueue<OperationJob, object>(async (owner, _job, _payload, signal) => {
    ran.push(owner); await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }));
  }, Date.now, async (_owner, value) => { finished.push(value); });
  queue.create('a', job('first'), {}); queue.create('b', job('second'), {});
  await queue.close(); expect(ran).toEqual(['a']); expect(finished).toHaveLength(2);
  for (const value of finished) expect(value).toMatchObject({ status: 'cancelled', code: 'SERVER_STOPPED', finishedAt: expect.any(String) });
});
