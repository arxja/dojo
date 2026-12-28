type TaskStatus = "pending" | "running" | "completed" | "failed";

export type TaskFn = () => unknown; // may return a Promise; awaited

export interface TaskQueueOptions {
  concurrency?: number;
}

export interface TaskQueueState {
  pending: number;
  running: number;
  completed: number;
  failed: number;
}

export type IdleCallback = () => void;

interface Task {
  id: number;
  taskFn: TaskFn;
  status: TaskStatus;
  retries: number; // 0 or 1 effectively
  canceled: boolean;
}

export class TaskQueue {
  readonly concurrency: number;

  private pending: Task[] = [];
  private running = new Map<number, Task>();
  private completed = new Map<number, Task>();
  private failed = new Map<number, Task>();
  private taskId = 0;
  private idleCallbacks: IdleCallback[] = [];

  constructor({ concurrency = 2 }: TaskQueueOptions = {}) {
    this.concurrency = concurrency;
  }

  add(taskFn: TaskFn): number {
    const id = ++this.taskId;
    const task: Task = {
      id,
      taskFn,
      status: "pending",
      retries: 0,
      canceled: false,
    };
    this.pending.push(task);
    this._runNext();
    return id;
  }

  cancel(id: number): boolean {
    const index = this.pending.findIndex((t) => t.id === id);
    if (index !== -1) {
      this.pending[index].canceled = true;
      this.pending.splice(index, 1);
      return true;
    }
    return false;
  }

  retry(id: number): boolean {
    const task = this.failed.get(id);
    if (!task || task.retries >= 1) return false;
    task.status = "pending";
    task.retries++;
    this.failed.delete(id);
    this.pending.push(task);
    this._runNext();
    return true;
  }

  onIdle(cb: IdleCallback): void {
    this.idleCallbacks.push(cb);
  }

  getState(): TaskQueueState {
    return {
      pending: this.pending.length,
      running: this.running.size,
      completed: this.completed.size,
      failed: this.failed.size,
    };
  }

  private _runNext(): void {
    while (
      this.running.size < this.concurrency &&
      this.pending.length > 0
    ) {
      const task = this.pending.shift()!;
      if (task.canceled) continue;
      void this._execute(task);
    }

    if (this.pending.length === 0 && this.running.size === 0) {
      this._notifyIdle();
    }
  }

  private async _execute(task: Task): Promise<void> {
    task.status = "running";
    this.running.set(task.id, task);
    try {
      await task.taskFn();
      task.status = "completed";
      this.completed.set(task.id, task);
    } catch {
      task.status = "failed";
      this.failed.set(task.id, task);
    } finally {
      this.running.delete(task.id);
      this._runNext();
    }
  }

  private _notifyIdle(): void {
    this.idleCallbacks.forEach((cb) => cb());
    this.idleCallbacks = [];
  }
}
