import { AdvancedEventEmitter } from "./event-emitter";

type MyEvents = {
  click: [MouseEvent];
  change: [value: string, index: number];
  error: [Error];
};

const emitter = new AdvancedEventEmitter<MyEvents>();

emitter.on("click", (e) => {
  //          ^ e: MouseEvent  ← inferred from the tuple
});

emitter.on("change", (value, index) => {
  //                 ^ string, ^ number
});

emitter.once("click", (e) => {
  /* fires once */
});

emitter.emit("click", new MouseEvent("click")); // ✓
emitter.emit("change", "hello", 42); // ✓
// emitter.emit("change", 42, "hello"); // ✗ compile error

// emitter.on("click", 123); // ✗ compile error
// emitter.on("nonexistent", () => {}); // ✗ compile error

emitter.onAny((eventName, ...args) => {
  //         ^ string, ^ unknown[]
});
