const objectHashStore = new WeakMap<object, string>();
let nextId = 0;

export function getObjectHash(obj: object): string {
  const existing = objectHashStore.get(obj);
  if (existing !== undefined) return existing;
  const id = `obj_${nextId++}`;
  objectHashStore.set(obj, id);
  return id;
}

export function hashKey(key: unknown): string {
  if (key === null) return "null";
  if (key === undefined) return "undefined";
  // Split into two checks so the narrowing to `object` is unambiguous.
  if (typeof key === "object" && key !== null) return getObjectHash(key);
  if (typeof key === "function") return getObjectHash(key);
  return String(key);
}

/** Map equality semantics: SameValueZero (NaN === NaN, +0 === -0). */
function sameValueZero(a: unknown, b: unknown): boolean {
  return a === b || (a !== a && b !== b);
}

type Entry<K, V> = [key: K, value: V];

export class HashMap<K, V> implements Iterable<Entry<K, V>> {
  #capacity: number;
  #buckets: Array<Array<Entry<K, V>>>;
  #size = 0;
  readonly loadFactor: number;

  constructor(initialCapacity = 16, loadFactor = 0.75) {
    if (!Number.isInteger(initialCapacity) || initialCapacity < 1) {
      throw new RangeError("initialCapacity must be a positive integer");
    }
    if (!(loadFactor > 0 && loadFactor < 1)) {
      throw new RangeError("loadFactor must be in (0, 1)");
    }
    this.#capacity = initialCapacity;
    this.loadFactor = loadFactor;
    this.#buckets = this.#makeBuckets(initialCapacity);
  }

  get size(): number {
    return this.#size;
  }

  get capacity(): number {
    return this.#capacity;
  }

  #makeBuckets(n: number): Array<Array<Entry<K, V>>> {
    return Array.from({ length: n }, () => [] as Array<Entry<K, V>>);
  }

  /** Bucket index for an already-stringified key. */
  #bucketIndex(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = (hash * 31 + str.charCodeAt(i)) & 0x7fffffff;
    }
    return hash % this.#capacity;
  }

  #indexOf(bucket: Array<Entry<K, V>>, key: K): number {
    for (let i = 0; i < bucket.length; i++) {
      if (sameValueZero(bucket[i][0], key)) return i;
    }
    return -1;
  }

  set(key: K, value: V): this {
    const hash = hashKey(key);
    let bucket = this.#buckets[this.#bucketIndex(hash)];

    const existing = this.#indexOf(bucket, key);
    if (existing !== -1) {
      bucket[existing] = [key, value];
      return this;
    }

    if ((this.#size + 1) / this.#capacity > this.loadFactor) {
      this.#resize();
      bucket = this.#buckets[this.#bucketIndex(hash)]; // buckets changed
    }

    bucket.push([key, value]);
    this.#size++;
    return this;
  }

  get(key: K): V | undefined {
    const bucket = this.#buckets[this.#bucketIndex(hashKey(key))];
    const i = this.#indexOf(bucket, key);
    return i === -1 ? undefined : bucket[i][1];
  }

  has(key: K): boolean {
    const bucket = this.#buckets[this.#bucketIndex(hashKey(key))];
    return this.#indexOf(bucket, key) !== -1;
  }

  delete(key: K): boolean {
    const bucket = this.#buckets[this.#bucketIndex(hashKey(key))];
    const i = this.#indexOf(bucket, key);
    if (i === -1) return false;
    bucket.splice(i, 1);
    this.#size--;
    return true;
  }

  clear(): void {
    this.#buckets = this.#makeBuckets(this.#capacity);
    this.#size = 0;
  }

  #resize(): void {
    const old = this.#buckets;
    this.#capacity *= 2;
    this.#buckets = this.#makeBuckets(this.#capacity);

    for (const bucket of old) {
      for (const [k, v] of bucket) {
        this.#buckets[this.#bucketIndex(hashKey(k))].push([k, v]);
      }
    }
  }

  *entries(): IterableIterator<Entry<K, V>> {
    for (const bucket of this.#buckets) {
      for (const entry of bucket) {
        yield [entry[0], entry[1]];
      }
    }
  }

  *keys(): IterableIterator<K> {
    for (const [key] of this.entries()) yield key;
  }

  *values(): IterableIterator<V> {
    for (const [, value] of this.entries()) yield value;
  }

  [Symbol.iterator](): IterableIterator<Entry<K, V>> {
    return this.entries();
  }

  forEach(
    callbackfn: (value: V, key: K, map: this) => void,
    thisArg?: unknown,
  ): void {
    for (const [key, value] of this.entries()) {
      callbackfn.call(thisArg, value, key, this);
    }
  }
}
