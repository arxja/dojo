import { describe, it, expect, beforeEach } from "vitest";
import { hashKey, getObjectHash, HashMap } from "./ts/main";
import { vi } from "vitest";

describe("hashKey", () => {
  it("maps null and undefined to distinct sentinels", () => {
    expect(hashKey(null)).toBe("null");
    expect(hashKey(undefined)).toBe("undefined");
    expect(hashKey(null)).not.toBe(hashKey(undefined));
  });

  it("stringifies primitives via String()", () => {
    expect(hashKey("abc")).toBe("abc");
    expect(hashKey(42)).toBe("42");
    expect(hashKey(true)).toBe("true");
    expect(hashKey(10n)).toBe("10");
  });

  it("gives every object a stable, unique id", () => {
    const a = {};
    const b = {};
    expect(hashKey(a)).toMatch(/^obj_\d+$/);
    expect(hashKey(a)).toBe(hashKey(a)); // stable
    expect(hashKey(a)).not.toBe(hashKey(b)); // identity-distinct
  });

  it("treats functions as objects (identity), not as String(fn)", () => {
    const f = () => {};
    const g = () => {};
    expect(hashKey(f)).toMatch(/^obj_\d+$/);
    expect(hashKey(f)).not.toBe(hashKey(g));
    expect(hashKey(f)).not.toBe("() => {}");
  });

  it("gives the same id through getObjectHash as through hashKey", () => {
    const o = {};
    expect(hashKey(o)).toBe(getObjectHash(o));
  });

  it("collides on primitives by design (hash is lossy)", () => {
    // This is the documented weakness that SameValueZero in the map must fix.
    expect(hashKey(1)).toBe(hashKey("1"));
    expect(hashKey(NaN)).toBe(hashKey("NaN"));
    expect(hashKey(-0)).toBe(hashKey(0));
  });
});

describe("HashMap — primitives", () => {
  let map: HashMap<unknown, string>;
  beforeEach(() => {
    map = new HashMap();
  });

  it("stores and retrieves by value", () => {
    map.set("a", "1");
    map.set(2, "2");
    expect(map.get("a")).toBe("1");
    expect(map.get(2)).toBe("2");
    expect(map.size).toBe(2);
  });

  it("distinguishes 1 from '1' (SameValueZero, not string equality)", () => {
    map.set(1, "number");
    map.set("1", "string");
    expect(map.get(1)).toBe("number");
    expect(map.get("1")).toBe("string");
    expect(map.size).toBe(2);
  });

  it("treats NaN as equal to itself", () => {
    map.set(NaN, "nan");
    expect(map.has(NaN)).toBe(true);
    expect(map.get(NaN)).toBe("nan");
  });

  it("treats +0 and -0 as the same key", () => {
    map.set(0, "zero");
    expect(map.get(-0)).toBe("zero");
    map.set(-0, "negative zero");
    expect(map.size).toBe(1);
    expect(map.get(0)).toBe("negative zero");
  });

  it("distinguishes null from undefined from 'null'", () => {
    map.set(null, "n");
    map.set(undefined, "u");
    map.set("null", "s");
    expect(map.get(null)).toBe("n");
    expect(map.get(undefined)).toBe("u");
    expect(map.get("null")).toBe("s");
    expect(map.size).toBe(3);
  });
});

describe("HashMap — reference keys", () => {
  it("keys objects by reference, not structure", () => {
    const map = new HashMap<object, string>();
    const a = { x: 1 };
    const b = { x: 1 }; // structurally equal
    map.set(a, "a");
    expect(map.get(a)).toBe("a");
    expect(map.has(b)).toBe(false); // ← the whole point
    expect(map.size).toBe(1);
  });

  it("supports functions as keys", () => {
    const map = new HashMap<() => void, string>();
    const f = () => {};
    const g = () => {};
    map.set(f, "f").set(g, "g");
    expect(map.get(f)).toBe("f");
    expect(map.get(g)).toBe("g");
    expect(map.size).toBe(2);
  });

  it("updates rather than duplicates on repeated set of the same key", () => {
    const map = new HashMap<object, number>();
    const k = {};
    map.set(k, 1).set(k, 2);
    expect(map.size).toBe(1);
    expect(map.get(k)).toBe(2);
  });
});

describe("HashMap — mutation", () => {
  let map: HashMap<string, number>;
  beforeEach(() => {
    map = new HashMap();
  });

  it("returns this for chaining", () => {
    expect(map.set("a", 1)).toBe(map);
  });

  it("delete removes only the matching key and reports it", () => {
    map.set("a", 1).set("b", 2);
    expect(map.delete("a")).toBe(true);
    expect(map.delete("a")).toBe(false); // idempotent miss
    expect(map.has("a")).toBe(false);
    expect(map.get("b")).toBe(2);
    expect(map.size).toBe(1);
  });

  it("clear empties the map but keeps it usable", () => {
    map.set("a", 1).set("b", 2);
    map.clear();
    expect(map.size).toBe(0);
    expect(map.has("a")).toBe(false);
    map.set("c", 3);
    expect(map.get("c")).toBe(3);
  });
});

describe("HashMap — resize", () => {
  it("preserves all entries across a resize", () => {
    const map = new HashMap<number, number>(2, 0.75); // tiny → forces growth
    const initialCapacity = map.capacity;
    for (let i = 0; i < 100; i++) map.set(i, i * 10);

    expect(map.capacity).toBeGreaterThan(initialCapacity);
    expect(map.size).toBe(100);
    for (let i = 0; i < 100; i++) expect(map.get(i)).toBe(i * 10);
  });

  it("keeps object identity across a resize", () => {
    const map = new HashMap<object, string>(2, 0.5);
    const keys = Array.from({ length: 50 }, () => ({}));
    keys.forEach((k, i) => map.set(k, `v${i}`));
    keys.forEach((k, i) => expect(map.get(k)).toBe(`v${i}`));
  });

  it("does not double-count when set() overwrites after crossing the threshold", () => {
    const map = new HashMap<string, number>(2, 0.75);
    map.set("a", 1).set("b", 2);  // may cross threshold
    map.set("a", 99);             // overwrite, must not grow size
    expect(map.size).toBe(2);
    expect(map.get("a")).toBe(99);
  });
});

describe("HashMap — iteration", () => {
  it("yields all entries via iterator, keys, values, entries", () => {
    const map = new HashMap<string, number>();
    map.set("a", 1).set("b", 2).set("c", 3);

    expect([...map]).toHaveLength(3);
    expect(new Set([...map.keys()])).toEqual(new Set(["a", "b", "c"]));
    expect(new Set([...map.values()])).toEqual(new Set([1, 2, 3]));
    expect(new Set([...map.entries()].map(([k, v]) => `${k}:${v}`)))
      .toEqual(new Set(["a:1", "b:2", "c:3"]));
  });

  it("forEach passes (value, key, map) and honors thisArg", () => {
    const map = new HashMap<string, number>();
    map.set("a", 1).set("b", 2);

    const spy = vi.fn();
    const ctx = { tag: "ctx" };
    map.forEach(function (this: typeof ctx, v, k, m) {
      spy(v, k, m, this.tag);
    }, ctx);

    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy).toHaveBeenCalledWith(1, "a", map, "ctx");
    expect(spy).toHaveBeenCalledWith(2, "b", map, "ctx");
  });
});

describe("HashMap — constructor", () => {
  it("rejects bad capacity", () => {
    expect(() => new HashMap(0)).toThrow(RangeError);
    expect(() => new HashMap(-1)).toThrow(RangeError);
    expect(() => new HashMap(1.5)).toThrow(RangeError);
  });

  it("rejects bad load factor", () => {
    expect(() => new HashMap(16, 0)).toThrow(RangeError);
    expect(() => new HashMap(16, 1)).toThrow(RangeError);
  });

  it("exposes capacity and loadFactor", () => {
    const m = new HashMap(32, 0.5);
    expect(m.capacity).toBe(32);
    expect(m.loadFactor).toBe(0.5);
  });
});