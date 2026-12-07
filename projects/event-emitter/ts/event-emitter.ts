// ─── Types ──────────────────────────────────────────────────────────────────

/** A callback for an event whose arguments are the tuple `Args`. */
type Listener<Args extends unknown[]> = (...args: Args) => void;

/**
 * A `Listener` that may carry a reference back to the original
 * listener it wraps. Used by `once()` so `off()` can find it.
 */
type OnceWrapper<Args extends unknown[]> = Listener<Args> & {
  _original?: Listener<Args>;
};

/**
 * Shape of the event map you'll pass as T.
 * Each key is an event name; each value is its argument tuple.
 * Example: { click: [MouseEvent]; change: [string, number] }
 */
type EventMap = Record<string, unknown[]>;

// ─── Base emitter ──────────────────────────────────────────────────────────

export class EventEmitter<T extends EventMap> {
  protected _events: { [K in keyof T]?: OnceWrapper<T[K]>[] } = {};

  /** Register a listener for `event`. */
  on<K extends keyof T>(event: K, listener: Listener<T[K]>): this {
    const list = this._events[event] ?? [];
    list.push(listener);
    this._events[event] = list;
    return this;
  }

  /** Register a listener that fires at most once. */
  once<K extends keyof T>(event: K, listener: Listener<T[K]>): this {
    const wrapper: OnceWrapper<T[K]> = (...args) => {
      this.off(event, wrapper);
      listener(...args);
    };
    wrapper._original = listener;
    return this.on(event, wrapper);
  }

  /** Remove a specific listener, or all listeners for `event` if none is given. */
  off<K extends keyof T>(event: K): this;
  off<K extends keyof T>(event: K, listener: Listener<T[K]>): this;
  off<K extends keyof T>(event: K, listener?: Listener<T[K]>): this {
    const list = this._events[event];
    if (!list) return this;

    if (!listener) {
      delete this._events[event];
      return this;
    }

    const filtered = list.filter(
      (fn) => fn !== listener && fn._original !== listener,
    );

    if (filtered.length === 0) {
      delete this._events[event];
    } else {
      this._events[event] = filtered;
    }
    return this;
  }

  /** Fire `event`, calling all listeners with `args`. Returns true if any ran. */
  emit<K extends keyof T>(event: K, ...args: T[K]): boolean {
    const list = this._events[event];
    if (!list || list.length === 0) return false;

    for (const fn of [...list]) fn(...args);
    return true;
  }

  /** Number of listeners currently registered for `event`. */
  listenerCount<K extends keyof T>(event: K): number {
    return this._events[event]?.length ?? 0;
  }

  /** Remove every listener for every event. */
  removeAllListeners(): this {
    this._events = {};
    return this;
  }
}

// ─── Advanced emitter ──────────────────────────────────────────────────────

export class AdvancedEventEmitter<T extends EventMap> extends EventEmitter<T> {
  private maxListeners = 10;
  private warnings = true;
  private wildcardListeners: Listener<[string, ...unknown[]]>[] = [];

  setMaxListeners(n: number): this {
    this.maxListeners = n;
    return this;
  }

  override on<K extends keyof T>(event: K, listener: Listener<T[K]>): this {
    super.on(event, listener);

    const count = this.listenerCount(event);
    if (this.warnings && count > this.maxListeners) {
      console.warn(
        `MaxListenersExceededWarning: Possible EventEmitter memory leak detected. ` +
          `${count} ${String(event)} listeners added. ` +
          `Use emitter.setMaxListeners() to increase limit`,
      );
    }
    return this;
  }

  override emit<K extends keyof T>(event: K, ...args: T[K]): boolean {
    // 'error' special-case: throw if emitted with an Error and nobody is listening.
    if (
      (event as string) === "error" &&
      this.listenerCount(event) === 0 &&
      args[0] instanceof Error
    ) {
      throw args[0];
    }

    const had = super.emit(event, ...args);

    // Wildcard listeners get (eventName, ...args).
    for (const fn of [...this.wildcardListeners]) {
      fn(String(event), ...args);
    }

    return had || this.wildcardListeners.length > 0;
  }

  override removeAllListeners(): this {
    super.removeAllListeners();
    this.wildcardListeners = [];
    return this;
  }

  eventNames(): (keyof T)[] {
    return Object.keys(this._events) as (keyof T)[];
  }

  listenersFor<K extends keyof T>(event: K): Listener<T[K]>[] {
    return [...(this._events[event] ?? [])];
  }

  addListener<K extends keyof T>(event: K, listener: Listener<T[K]>): this {
    return this.on(event, listener);
  }

  removeListener<K extends keyof T>(event: K, listener: Listener<T[K]>): this {
    return this.off(event, listener);
  }

  onAny(listener: Listener<[string, ...unknown[]]>): this {
    this.wildcardListeners.push(listener);
    return this;
  }
}
