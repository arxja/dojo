import { describe, it, expect, vi, afterEach } from "vitest";
import { StateMachine, type MachineConfig } from "./ts/main";

afterEach(() => {
  vi.restoreAllMocks();
});

// ─── Shared context types ────────────────────────────────────
type EmptyCtx = Record<string, unknown>;
type CountCtx = { count: number };

// ─── Toggle ──────────────────────────────────────────────────
const makeToggle = () =>
  new StateMachine<EmptyCtx, "off" | "on">({
    initial: "off",
    context: {},
    states: {
      off: { on: { TOGGLE: "on" } },
      on: { on: { TOGGLE: "off" } },
    },
  });

describe("toggle machine", () => {
  it("starts in the initial state", () => {
    expect(makeToggle().state).toBe("off");
  });

  it("transitions on a valid event", () => {
    const m = makeToggle();
    expect(m.transition("TOGGLE")).toBe(true);
    expect(m.state).toBe("on");
    expect(m.transition("TOGGLE")).toBe(true);
    expect(m.state).toBe("off");
  });

  it("returns false and warns on unknown event", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const m = makeToggle();
    expect(m.transition("NOPE")).toBe(false);
    expect(m.state).toBe("off");
    expect(warn).toHaveBeenCalledOnce();
  });
});

// ─── Constructor validation (runtime guard) ──────────────────
describe("constructor", () => {
  it("accepts a well-typed config", () => {
    expect(() => makeToggle()).not.toThrow();
  });

  it("throws when initial state is missing from states (runtime)", () => {
    // TS prevents this in normal use. This test simulates a config
    // that sneaks past the type system (e.g. parsed from JSON) and
    // proves the runtime guard still fires.
    const badConfig = {
      initial: "off",
      context: {},
      states: {},
    } as unknown as MachineConfig<EmptyCtx, "off" | "on">;

    expect(() => new StateMachine(badConfig)).toThrow(/Invalid initial state/);
  });
});

// ─── Guards ──────────────────────────────────────────────────
describe("guards", () => {
  const makeGuarded = (count: number) =>
    new StateMachine<CountCtx, "idle" | "active">({
      initial: "idle",
      context: { count },
      states: {
        idle: {
          on: {
            GO: { target: "active", guard: (ctx) => ctx.count > 0 },
          },
        },
        active: { on: { STOP: "idle" } },
      },
    });

  it("blocks transition when guard returns false", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const m = makeGuarded(0);
    expect(m.transition("GO")).toBe(false);
    expect(m.state).toBe("idle");
  });

  it("allows transition when guard returns true", () => {
    const m = makeGuarded(5);
    expect(m.transition("GO")).toBe(true);
    expect(m.state).toBe("active");
  });
});

// ─── Lifecycle order ─────────────────────────────────────────
describe("lifecycle", () => {
  it("fires exit → action → entry, in order", () => {
    const order: string[] = [];
    const m = new StateMachine<EmptyCtx, "a" | "b">({
      initial: "a",
      context: {},
      states: {
        a: {
          exit: () => {
            order.push("exit-a");
          },
          on: {
            GO: {
              target: "b",
              action: () => {
                order.push("action");
              },
            },
          },
        },
        b: {
          entry: () => {
            order.push("entry-b");
          },
        },
      },
    });
    m.transition("GO");
    expect(order).toEqual(["exit-a", "action", "entry-b"]);
  });

  it("action receives context and can mutate it", () => {
    const m = new StateMachine<CountCtx, "a" | "b">({
      initial: "a",
      context: { count: 0 },
      states: {
        a: {
          on: {
            GO: {
              target: "b",
              action: (ctx) => {
                ctx.count++;
              },
            },
          },
        },
        b: {},
      },
    });
    m.transition("GO");
    expect(m.context.count).toBe(1);
  });

  it("passes payload to action", () => {
    const received: unknown[] = [];
    const m = new StateMachine<EmptyCtx, "a" | "b">({
      initial: "a",
      context: {},
      states: {
        a: {
          on: {
            GO: {
              target: "b",
              action: (_ctx, payload) => {
                received.push(payload);
              },
            },
          },
        },
        b: {},
      },
    });
    m.transition("GO", { ok: true });
    expect(received).toEqual([{ ok: true }]);
  });
});

// ─── Listeners ───────────────────────────────────────────────
describe("listeners", () => {
  it("notifies with the full change object", () => {
    const m = makeToggle();
    const spy = vi.fn();
    m.onChange(spy);
    m.transition("TOGGLE", { reason: "user" });
    expect(spy).toHaveBeenCalledOnce();
    expect(spy).toHaveBeenCalledWith({
      previousState: "off",
      currentState: "on",
      event: "TOGGLE",
      payload: { reason: "user" },
      context: {},
    });
  });

  it("onChange returns an unsubscribe function", () => {
    const m = makeToggle();
    const spy = vi.fn();
    const off = m.onChange(spy);
    off();
    m.transition("TOGGLE");
    expect(spy).not.toHaveBeenCalled();
  });

  it("multiple listeners all fire", () => {
    const m = makeToggle();
    const a = vi.fn();
    const b = vi.fn();
    m.onChange(a);
    m.onChange(b);
    m.transition("TOGGLE");
    expect(a).toHaveBeenCalledOnce();
    expect(b).toHaveBeenCalledOnce();
  });

  it("does not fire when transition is blocked", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const m = new StateMachine<CountCtx, "idle" | "active">({
      initial: "idle",
      context: { count: 0 },
      states: {
        idle: {
          on: {
            GO: { target: "active", guard: (ctx) => ctx.count > 0 },
          },
        },
        active: {},
      },
    });
    const spy = vi.fn();
    m.onChange(spy);
    m.transition("GO");
    expect(spy).not.toHaveBeenCalled();
  });
});

// ─── Queries ─────────────────────────────────────────────────
describe("queries", () => {
  it("can() reports whether an event is handled now", () => {
    const m = makeToggle();
    expect(m.can("TOGGLE")).toBe(true);
    expect(m.can("NOPE")).toBe(false);
  });

  it("getAllowedTransitions() lists current state's events", () => {
    expect(makeToggle().getAllowedTransitions()).toEqual(["TOGGLE"]);
  });
});

// ─── Reset ───────────────────────────────────────────────────
describe("reset", () => {
  it("returns to initial state", () => {
    const m = makeToggle();
    m.transition("TOGGLE");
    m.reset();
    expect(m.state).toBe("off");
  });

  it("notifies listeners with event 'RESET'", () => {
    const m = makeToggle();
    const spy = vi.fn();
    m.onChange(spy);
    m.transition("TOGGLE");
    m.reset();
    expect(spy).toHaveBeenLastCalledWith(
      expect.objectContaining({ currentState: "off", event: "RESET" }),
    );
  });
});

// ─── Type-level guarantees (compile-time checks) ─────────────
// These tests assert that the *type system* rejects bad configs.
describe("type-level guarantees", () => {
  it("rejects a typo in the initial state", () => {
    const bad: MachineConfig<EmptyCtx, "off" | "on"> = {
      // @ts-expect-error — "iddl" is not in "off" | "on"
      initial: "iddl",
      context: {},
      states: { off: {}, on: {} },
    };
    expect(bad).toBeDefined();
  });

  it("requires every state to be present", () => {
    const bad: MachineConfig<EmptyCtx, "off" | "on"> = {
      initial: "off",
      context: {},
      // @ts-expect-error — "on" is missing
      states: { off: {} },
    };
    expect(bad).toBeDefined();
  });

  it("rejects a typo in a transition target", () => {
    const bad: MachineConfig<EmptyCtx, "off" | "on"> = {
      initial: "off",
      context: {},
      states: {
        off: {
          // @ts-expect-error — "onn" is not in "off" | "on"
          on: { TOGGLE: "onn" },
        },
        on: { on: { TOGGLE: "off" } },
      },
    };
    expect(bad).toBeDefined();
  });

  it("rejects a guard that returns void", () => {
    const bad: MachineConfig<EmptyCtx, "a" | "b"> = {
      initial: "a",
      context: {},
      states: {
        a: {
          on: {
            GO: {
              target: "b",
              // @ts-expect-error — void is not assignable to boolean
              guard: () => {
                // no return
              },
            },
          },
        },
        b: {},
      },
    };
    expect(bad).toBeDefined();
  });
});
