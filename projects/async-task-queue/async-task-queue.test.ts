import { describe, it, expect, vi } from "vitest";
import { TaskQueue } from "./ts/queue";

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Let all queued microtasks + the next macrotask settle. */
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

describe("TaskQueue – ids & ordering", () => {
  it("assigns sequential ids starting at 1", () => {
    const q = new TaskQueue();
    expect(q.add(async () => {})).toBe(1);
    expect(q.add(async () => {})).toBe(2);
    expect(q.add(async () => {})).toBe(3);
  });

  it("runs tasks in FIFO order", async () => {
    const q = new TaskQueue({ concurrency: 1 });
    const order: number[] = [];
    q.add(async () => {
      order.push(1);
    });
    q.add(async () => {
      order.push(2);
    });
    q.add(async () => {
      order.push(3);
    });
    await flush();
    expect(order).toEqual([1, 2, 3]);
  });
});

describe("TaskQueue – concurrency", () => {
  it("defaults to concurrency 2", () => {
    const q = new TaskQueue();
    const d1 = deferred(),
      d2 = deferred(),
      d3 = deferred();
    q.add(() => d1.promise);
    q.add(() => d2.promise);
    q.add(() => d3.promise);
    expect(q.getState()).toEqual({
      pending: 1,
      running: 2,
      completed: 0,
      failed: 0,
    });
  });

  it("starts a pending task when a running slot frees up", async () => {
    const q = new TaskQueue({ concurrency: 2 });
    const d1 = deferred(),
      d2 = deferred(),
      d3 = deferred();
    q.add(() => d1.promise);
    q.add(() => d2.promise);
    q.add(() => d3.promise);

    expect(q.getState()).toEqual({
      pending: 1,
      running: 2,
      completed: 0,
      failed: 0,
    });

    d1.resolve();
    await flush();

    expect(q.getState()).toEqual({
      pending: 0,
      running: 2,
      completed: 1,
      failed: 0,
    });

    d2.resolve();
    d3.resolve();
    await flush();

    expect(q.getState()).toEqual({
      pending: 0,
      running: 0,
      completed: 3,
      failed: 0,
    });
  });
});

describe("TaskQueue – completion & failure", () => {
  it("moves a resolved task to completed", async () => {
    const q = new TaskQueue();
    q.add(async () => {});
    await flush();
    expect(q.getState()).toEqual({
      pending: 0,
      running: 0,
      completed: 1,
      failed: 0,
    });
  });

  it("moves a rejected task to failed without throwing", async () => {
    const q = new TaskQueue();
    q.add(async () => {
      throw new Error("boom");
    });
    await flush();
    expect(q.getState()).toEqual({
      pending: 0,
      running: 0,
      completed: 0,
      failed: 1,
    });
  });

  it("catches a synchronous throw from taskFn", async () => {
    const q = new TaskQueue();
    q.add(() => {
      throw new Error("sync boom");
    });
    await flush();
    expect(q.getState().failed).toBe(1);
  });

  it("keeps cumulative counts in getState", async () => {
    const q = new TaskQueue({ concurrency: 1 });
    q.add(async () => {});
    q.add(async () => {
      throw new Error("x");
    });
    await flush();
    expect(q.getState()).toEqual({
      pending: 0,
      running: 0,
      completed: 1,
      failed: 1,
    });
  });
});

describe("TaskQueue – cancel", () => {
  it("cancels a pending task and removes it", () => {
    const q = new TaskQueue({ concurrency: 1 });
    const d = deferred();
    q.add(() => d.promise); // occupies the slot
    const id = q.add(async () => {}); // stays pending
    expect(q.getState().pending).toBe(1);

    expect(q.cancel(id)).toBe(true);
    expect(q.getState().pending).toBe(0);
  });

  it("never executes a canceled task", async () => {
    let ran = false;
    const q = new TaskQueue({ concurrency: 1 });
    const d = deferred();
    q.add(() => d.promise);
    const id = q.add(async () => {
      ran = true;
    });
    q.cancel(id);
    d.resolve();
    await flush();
    expect(ran).toBe(false);
    expect(q.getState().completed).toBe(1);
  });

  it("returns false for unknown id", () => {
    const q = new TaskQueue();
    expect(q.cancel(999)).toBe(false);
  });

  it("returns false for a running task", () => {
    const q = new TaskQueue();
    const d = deferred();
    const id = q.add(() => d.promise);
    expect(q.cancel(id)).toBe(false);
    expect(q.getState().running).toBe(1);
  });

  it("returns false for an already completed task", async () => {
    const q = new TaskQueue();
    const id = q.add(async () => {});
    await flush();
    expect(q.cancel(id)).toBe(false);
  });
});

describe("TaskQueue – retry", () => {
  it("retries a failed task once and can succeed", async () => {
    const q = new TaskQueue();
    let attempts = 0;
    const id = q.add(async () => {
      attempts++;
      if (attempts === 1) throw new Error("first fail");
    });

    await flush();
    expect(attempts).toBe(1);
    expect(q.getState().failed).toBe(1);

    expect(q.retry(id)).toBe(true);
    // retry() starts the task synchronously (running slot is taken before await)
    expect(q.getState().running).toBe(1);

    await flush();
    expect(attempts).toBe(2);
    expect(q.getState()).toEqual({
      pending: 0,
      running: 0,
      completed: 1,
      failed: 0,
    });
  });

  it("rejects a second retry", async () => {
    const q = new TaskQueue();
    const id = q.add(async () => {
      throw new Error("always");
    });

    await flush();
    expect(q.retry(id)).toBe(true);
    await flush();
    expect(q.getState().failed).toBe(1);

    expect(q.retry(id)).toBe(false);
  });

  it("returns false for unknown, pending, running, or completed ids", async () => {
    const q = new TaskQueue({ concurrency: 1 });
    const d = deferred();
    const runningId = q.add(() => d.promise);
    const pendingId = q.add(async () => {});

    expect(q.retry(999)).toBe(false);
    expect(q.retry(runningId)).toBe(false);
    expect(q.retry(pendingId)).toBe(false);

    d.resolve();
    await flush();
    expect(q.retry(runningId)).toBe(false); // now completed
  });
});

describe("TaskQueue – onIdle", () => {
  it("fires when the queue drains, not before", async () => {
    const q = new TaskQueue();
    const cb = vi.fn();
    q.onIdle(cb);

    const d = deferred();
    q.add(() => d.promise);
    expect(cb).not.toHaveBeenCalled();

    d.resolve();
    await flush();
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("fires all registered callbacks and clears them", async () => {
    const q = new TaskQueue();
    const a = vi.fn();
    const b = vi.fn();
    q.onIdle(a);
    q.onIdle(b);

    q.add(async () => {});
    await flush();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);

    // second drain: old callbacks must NOT re-fire
    q.add(async () => {});
    await flush();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
  });

  it("fires once when multiple tasks finish together", async () => {
    const q = new TaskQueue({ concurrency: 2 });
    const cb = vi.fn();
    q.onIdle(cb);

    const d1 = deferred(),
      d2 = deferred();
    q.add(() => d1.promise);
    q.add(() => d2.promise);

    d1.resolve();
    d2.resolve();
    await flush();
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("registered while already idle fires on the next drain only", async () => {
    const q = new TaskQueue();
    q.add(async () => {});
    await flush(); // queue is now idle

    const cb = vi.fn();
    q.onIdle(cb);
    expect(cb).not.toHaveBeenCalled(); // nothing triggers _runNext while idle

    q.add(async () => {});
    await flush();
    expect(cb).toHaveBeenCalledTimes(1);
  });
});
