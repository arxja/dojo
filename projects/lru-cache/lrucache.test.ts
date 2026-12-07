import { describe, it, expect, beforeEach } from "vitest";
import { MemoryLRUCache } from "./ts/main";

describe("MemoryLRUCache — construction", () => {
  it("rejects capacity 0", () => {
    expect(() => new MemoryLRUCache(0)).toThrow(RangeError);
  });
  it("rejects negative capacity", () => {
    expect(() => new MemoryLRUCache(-1)).toThrow(RangeError);
  });
  it("accepts capacity 1", () => {
    expect(() => new MemoryLRUCache(1)).not.toThrow();
  });
});

describe("MemoryLRUCache — get / peek", () => {
  let c: MemoryLRUCache<string, number>;
  beforeEach(() => {
    c = new MemoryLRUCache(2);
  });

  it("get of a missing key is undefined", () => {
    expect(c.get("nope")).toBeUndefined();
  });

  it("get returns a stored value", () => {
    c.put("a", 1);
    expect(c.get("a")).toBe(1);
  });

  it("peek returns a stored value", () => {
    c.put("a", 1);
    expect(c.peek("a")).toBe(1);
  });

  it("peek of a missing key is undefined", () => {
    expect(c.peek("nope")).toBeUndefined();
  });

  it("peek does NOT refresh recency", () => {
    c.put("a", 1);
    c.put("b", 2);
    c.peek("a"); // would refresh if it were get()
    c.put("c", 3); // should evict "a" (still LRU)
    expect(c.peek("a")).toBeUndefined();
    expect(c.peek("b")).toBe(2);
    expect(c.peek("c")).toBe(3);
  });
});

describe("MemoryLRUCache — put", () => {
  let c: MemoryLRUCache<string, number>;
  beforeEach(() => {
    c = new MemoryLRUCache(2);
  });

  it("stores a new key", () => {
    c.put("a", 1);
    expect(c.get("a")).toBe(1);
  });

  it("updates an existing key without growing", () => {
    c.put("a", 1);
    c.put("a", 2); // if this created a duplicate, size would be 2
    c.put("b", 3); // with size 2 already, this would evict something
    expect(c.get("b")).toBe(3); // b survived → update didn't grow
    expect(c.get("a")).toBe(2); // a survived → still exactly 2 entries
  });

  it("updating an existing key refreshes recency", () => {
    c.put("a", 1);
    c.put("b", 2);
    c.put("a", 10); // "a" is now MRU
    c.put("c", 3); // must evict "b"
    expect(c.get("a")).toBe(10);
    expect(c.get("b")).toBeUndefined();
  });
});

describe("MemoryLRUCache — eviction (the actual contract)", () => {
  it("evicts the least-recently-used, not the least-recently-inserted", () => {
    const c = new MemoryLRUCache<string, number>(2);
    c.put("a", 1);
    c.put("b", 2);
    c.get("a"); // "a" is now MRU, "b" is LRU
    c.put("c", 3); // evicts "b"
    expect(c.get("b")).toBeUndefined();
    expect(c.get("a")).toBe(1);
    expect(c.get("c")).toBe(3);
  });

  it("capacity 1 keeps only the newest key", () => {
    const c = new MemoryLRUCache<string, number>(1);
    c.put("a", 1);
    c.put("b", 2);
    expect(c.get("a")).toBeUndefined();
    expect(c.get("b")).toBe(2);
  });

  it("evicts correctly across many insertions", () => {
    const c = new MemoryLRUCache<number, number>(3);
    for (let i = 0; i < 10; i++) c.put(i, i);
    // only 7,8,9 survive
    expect(c.peek(6)).toBeUndefined();
    expect(c.peek(7)).toBe(7);
    expect(c.peek(8)).toBe(8);
    expect(c.peek(9)).toBe(9);
  });
});

describe("MemoryLRUCache — edge semantics", () => {
  it("supports object keys by identity", () => {
    const c = new MemoryLRUCache<object, string>(2);
    const a = { x: 1 };
    const b = { x: 1 }; // structurally equal, different reference
    c.put(a, "a");
    expect(c.get(a)).toBe("a");
    expect(c.get(b)).toBeUndefined();
  });

  it("does not treat a stored `undefined` value as a miss", () => {
    const c = new MemoryLRUCache<string, string | undefined>(2);
    c.put("a", undefined);
    c.put("b", "b");
    c.get("a"); // must refresh "a" even though value is undefined
    c.put("c", "c"); // should evict "b", not "a"
    expect(c.peek("b")).toBeUndefined();
    // "a" should still be present (distinguishably so)
    // ... but how do you distinguish "present with undefined" from "absent"?
    // You can't through get() — that's a contract question you must decide.
  });
});
