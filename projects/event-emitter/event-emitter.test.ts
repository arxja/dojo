import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { EventEmitter, AdvancedEventEmitter } from "./ts/event-emitter";

// Event map used across most tests.
//   click  → one arg
//   change → two args  (proves tuple/variadic plumbing)
//   error  → one Error (proves the special-case)
type TestEvents = {
  click: [string];
  change: [value: string, index: number];
  error: [Error];
};

// ─── Base EventEmitter ─────────────────────────────────────────────────────

describe("EventEmitter", () => {
  describe("on / emit", () => {
    it("calls a listener with the emitted args", () => {
      const em = new EventEmitter<TestEvents>();
      const spy = vi.fn();
      em.on("click", spy);
      em.emit("click", "target");
      expect(spy).toHaveBeenCalledOnce();
      expect(spy).toHaveBeenCalledWith("target");
    });

    it("passes multiple args for tuple events", () => {
      const em = new EventEmitter<TestEvents>();
      const spy = vi.fn();
      em.on("change", spy);
      em.emit("change", "foo", 42);
      expect(spy).toHaveBeenCalledWith("foo", 42);
    });

    it("calls all listeners in registration order", () => {
      const em = new EventEmitter<TestEvents>();
      const order: number[] = [];
      em.on("click", () => order.push(1));
      em.on("click", () => order.push(2));
      em.on("click", () => order.push(3));
      em.emit("click", "x");
      expect(order).toEqual([1, 2, 3]);
    });

    it("emit returns true when at least one listener ran", () => {
      const em = new EventEmitter<TestEvents>();
      em.on("click", () => {});
      expect(em.emit("click", "x")).toBe(true);
    });

    it("emit returns false when there are no listeners", () => {
      const em = new EventEmitter<TestEvents>();
      expect(em.emit("click", "x")).toBe(false);
    });

    it("on returns this for chaining", () => {
      const em = new EventEmitter<TestEvents>();
      expect(em.on("click", () => {})).toBe(em);
    });
  });

  describe("once", () => {
    it("fires exactly once", () => {
      const em = new EventEmitter<TestEvents>();
      const spy = vi.fn();
      em.once("click", spy);
      em.emit("click", "a");
      em.emit("click", "b");
      expect(spy).toHaveBeenCalledOnce();
      expect(spy).toHaveBeenCalledWith("a");
    });

    it("removes itself after firing", () => {
      const em = new EventEmitter<TestEvents>();
      em.once("click", () => {});
      expect(em.listenerCount("click")).toBe(1);
      em.emit("click", "x");
      expect(em.listenerCount("click")).toBe(0);
    });

    it("passes multiple args through to the wrapped listener", () => {
      const em = new EventEmitter<TestEvents>();
      const spy = vi.fn();
      em.once("change", spy);
      em.emit("change", "foo", 42);
      expect(spy).toHaveBeenCalledWith("foo", 42);
    });

    it("two once listeners on the same event both fire on first emit", () => {
      // Even though each removes itself, we iterate over a clone.
      const em = new EventEmitter<TestEvents>();
      const a = vi.fn();
      const b = vi.fn();
      em.once("click", a);
      em.once("click", b);
      em.emit("click", "x");
      expect(a).toHaveBeenCalledOnce();
      expect(b).toHaveBeenCalledOnce();
    });
  });

  describe("off", () => {
    it("removes a specific listener", () => {
      const em = new EventEmitter<TestEvents>();
      const keep = vi.fn();
      const drop = vi.fn();
      em.on("click", keep);
      em.on("click", drop);
      em.off("click", drop);
      em.emit("click", "x");
      expect(keep).toHaveBeenCalledOnce();
      expect(drop).not.toHaveBeenCalled();
    });

    it("removes all listeners for an event when no listener is given", () => {
      const em = new EventEmitter<TestEvents>();
      em.on("click", () => {});
      em.on("click", () => {});
      em.off("click");
      expect(em.listenerCount("click")).toBe(0);
    });

    it("removes a once wrapper by its original reference", () => {
      // The stored fn is the wrapper; `_original` links back to the user's fn.
      const em = new EventEmitter<TestEvents>();
      const original = vi.fn();
      em.once("click", original);
      em.off("click", original);
      em.emit("click", "x");
      expect(original).not.toHaveBeenCalled();
      expect(em.listenerCount("click")).toBe(0);
    });

    it("is a no-op for an unknown event", () => {
      const em = new EventEmitter<TestEvents>();
      expect(() => em.off("click")).not.toThrow();
    });

    it("returns this for chaining", () => {
      const em = new EventEmitter<TestEvents>();
      const listener = () => {};
      em.on("click", listener);
      expect(em.off("click", listener)).toBe(em);
    });
  });

  describe("emit mutation safety", () => {
    it("does not skip a listener that gets removed by an earlier one", () => {
      const em = new EventEmitter<TestEvents>();
      const second = vi.fn();
      em.on("click", () => em.off("click", second));
      em.on("click", second);
      em.emit("click", "x");
      // `second` was removed mid-iteration, but the clone protects it.
      expect(second).toHaveBeenCalledOnce();
    });

    it("a listener that removes itself does not break the loop", () => {
      const em = new EventEmitter<TestEvents>();
      const third = vi.fn();
      const selfRemover = vi.fn(() => em.off("click", selfRemover));
      em.on("click", selfRemover);
      em.on("click", third);
      em.emit("click", "x");
      expect(selfRemover).toHaveBeenCalledOnce();
      expect(third).toHaveBeenCalledOnce();
      // Second emit should not re-run selfRemover.
      em.emit("click", "y");
      expect(selfRemover).toHaveBeenCalledOnce();
      expect(third).toHaveBeenCalledTimes(2);
    });
  });

  describe("listenerCount", () => {
    it("counts listeners for an event", () => {
      const em = new EventEmitter<TestEvents>();
      expect(em.listenerCount("click")).toBe(0);
      em.on("click", () => {});
      em.on("click", () => {});
      expect(em.listenerCount("click")).toBe(2);
    });
  });

  describe("removeAllListeners", () => {
    it("clears all events", () => {
      const em = new EventEmitter<TestEvents>();
      em.on("click", () => {});
      em.on("change", () => {});
      em.removeAllListeners();
      expect(em.listenerCount("click")).toBe(0);
      expect(em.listenerCount("change")).toBe(0);
    });

    it("returns this for chaining", () => {
      const em = new EventEmitter<TestEvents>();
      expect(em.removeAllListeners()).toBe(em);
    });
  });
});

// ─── AdvancedEventEmitter ──────────────────────────────────────────────────

describe("AdvancedEventEmitter", () => {
  describe("max-listeners warning", () => {
    let warn: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    });
    afterEach(() => {
      warn.mockRestore();
    });

    it("does not warn while at or below the limit", () => {
      const em = new AdvancedEventEmitter<TestEvents>();
      em.setMaxListeners(3);
      em.on("click", () => {});
      em.on("click", () => {});
      em.on("click", () => {});
      expect(warn).not.toHaveBeenCalled();
    });

    it("warns when the limit is exceeded", () => {
      const em = new AdvancedEventEmitter<TestEvents>();
      em.setMaxListeners(2);
      em.on("click", () => {});
      em.on("click", () => {});
      em.on("click", () => {}); // 3rd → warn
      expect(warn).toHaveBeenCalledOnce();
      expect(warn.mock.calls[0][0]).toContain("MaxListenersExceededWarning");
    });

    it("setMaxListeners returns this", () => {
      const em = new AdvancedEventEmitter<TestEvents>();
      expect(em.setMaxListeners(5)).toBe(em);
    });
  });

  describe("'error' special case", () => {
    it("throws when emitted with an Error and no listeners", () => {
      const em = new AdvancedEventEmitter<TestEvents>();
      const err = new Error("boom");
      expect(() => em.emit("error", err)).toThrow("boom");
    });

    it("does not throw when an error listener exists", () => {
      const em = new AdvancedEventEmitter<TestEvents>();
      const spy = vi.fn();
      em.on("error", spy);
      const err = new Error("boom");
      expect(() => em.emit("error", err)).not.toThrow();
      expect(spy).toHaveBeenCalledWith(err);
    });

    it("does not throw if the first arg is not an Error", () => {
      // `args[0] instanceof Error` guard in the impl. Cast because the
      // event map says the arg is an Error — we're deliberately violating
      // that contract to exercise the runtime branch.
      const em = new AdvancedEventEmitter<TestEvents>();
      const notErr = "not-an-error" as unknown as Error;
      expect(() => em.emit("error", notErr)).not.toThrow();
    });
  });

  describe("eventNames", () => {
    it("returns names with registered listeners", () => {
      const em = new AdvancedEventEmitter<TestEvents>();
      em.on("click", () => {});
      em.on("change", () => {});
      expect(em.eventNames().sort()).toEqual(["change", "click"]);
    });

    it("is empty initially", () => {
      const em = new AdvancedEventEmitter<TestEvents>();
      expect(em.eventNames()).toEqual([]);
    });

    it("drops a name once its last listener is removed", () => {
      const em = new AdvancedEventEmitter<TestEvents>();
      const fn = () => {};
      em.on("click", fn);
      em.off("click", fn);
      expect(em.eventNames()).toEqual([]);
    });
  });

  describe("listenersFor", () => {
    it("returns a copy of the internal array", () => {
      const em = new AdvancedEventEmitter<TestEvents>();
      em.on("click", () => {});
      const snapshot = em.listenersFor("click");
      snapshot.push(() => {});
      expect(em.listenerCount("click")).toBe(1);
    });
  });

  describe("addListener / removeListener aliases", () => {
    it("addListener behaves like on", () => {
      const em = new AdvancedEventEmitter<TestEvents>();
      const spy = vi.fn();
      em.addListener("click", spy);
      em.emit("click", "x");
      expect(spy).toHaveBeenCalledOnce();
    });

    it("removeListener behaves like off", () => {
      const em = new AdvancedEventEmitter<TestEvents>();
      const spy = vi.fn();
      em.on("click", spy);
      em.removeListener("click", spy);
      em.emit("click", "x");
      expect(spy).not.toHaveBeenCalled();
    });
  });

  describe("onAny / wildcard", () => {
    it("receives the event name followed by its args", () => {
      const em = new AdvancedEventEmitter<TestEvents>();
      const spy = vi.fn();
      em.onAny(spy);
      em.emit("click", "target");
      expect(spy).toHaveBeenCalledWith("click", "target");
    });

    it("receives multi-arg events correctly", () => {
      const em = new AdvancedEventEmitter<TestEvents>();
      const spy = vi.fn();
      em.onAny(spy);
      em.emit("change", "foo", 42);
      expect(spy).toHaveBeenCalledWith("change", "foo", 42);
    });

    it("fires alongside regular listeners", () => {
      const em = new AdvancedEventEmitter<TestEvents>();
      const regular = vi.fn();
      const wildcard = vi.fn();
      em.on("click", regular);
      em.onAny(wildcard);
      em.emit("click", "x");
      expect(regular).toHaveBeenCalledOnce();
      expect(wildcard).toHaveBeenCalledOnce();
    });

    it("emit returns true if only wildcard listeners exist", () => {
      const em = new AdvancedEventEmitter<TestEvents>();
      em.onAny(() => {});
      expect(em.emit("click", "x")).toBe(true);
    });

    it("removeAllListeners also clears wildcards", () => {
      const em = new AdvancedEventEmitter<TestEvents>();
      const spy = vi.fn();
      em.onAny(spy);
      em.removeAllListeners();
      em.emit("click", "x");
      expect(spy).not.toHaveBeenCalled();
    });
  });
});