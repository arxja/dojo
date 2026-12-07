export class MemoryLRUCache<K, V> {
  private cache: Map<K, V>;
  private capacity: number;

  constructor(capacity: number) {
    if (capacity <= 0) throw new RangeError("Capacity must be greater than 0");
    this.capacity = capacity;
    this.cache = new Map();
  }

  get(key: K): V | undefined {
    if (!this.cache.has(key)) return undefined;
    const value = this.cache.get(key) as V;
    this.cache.delete(key);
    this.cache.set(key, value);
    return value;
  }

  put(key: K, value: V): void {
    if (this.cache.has(key)) this.cache.delete(key);
    this.cache.set(key, value);
    if (this.cache.size > this.capacity) {
      const lruKey = this.cache.keys().next();
      if (!lruKey.done) this.cache.delete(lruKey.value);
    }
  }

  peek(key: K): V | undefined {
    return this.cache.get(key);
  }
}
