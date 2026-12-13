export type ToggleEvent = "TOGGLE";

export type FetchState = "idle" | "loading" | "success" | "error";
export type FetchEvent =
  | "FETCH"
  | "SUCCESS"
  | "ERROR"
  | "RETRY"
  | "RESET"
  | "CANCEL";

export type Guard<TCtx> = (ctx: TCtx, payload: unknown) => boolean;

export type Action<TCtx> = (ctx: TCtx, payload: unknown) => void;

export type Transition<TCtx, TState extends string> =
  | TState
  | {
      target: TState;
      guard?: Guard<TCtx>;
      action?: Action<TCtx>;
    };

export type StateConfig<TCtx, TState extends string> = {
  entry?: Action<TCtx>;
  exit?: Action<TCtx>;
  on?: Partial<Record<string, Transition<TCtx, TState>>>;
};

export type MachineConfig<TCtx extends object, TState extends string> = {
  initial: TState;
  states: Record<TState, StateConfig<TCtx, TState>>;
  context: TCtx; // Option B: context is required
};

export type ChangeListener<TCtx, TState extends string> = (args: {
  previousState: TState;
  currentState: TState;
  event: string;
  payload: unknown;
  context: TCtx;
}) => void;

export class StateMachine<
  TCtx extends object = Record<string, unknown>,
  TState extends string = string,
> {
  private initialState: TState;
  private currentState: TState;
  private states: Record<TState, StateConfig<TCtx, TState>>;
  context: TCtx; // public — original class exposes it
  private listeners: ChangeListener<TCtx, TState>[] = [];

  constructor(config: MachineConfig<TCtx, TState>) {
    this.initialState = config.initial;
    this.currentState = config.initial;
    this.states = config.states;
    this.context = config.context;

    if (!this.states[this.initialState]) {
      throw new Error(`Invalid initial state: ${this.initialState}`);
    }
  }

  get state(): TState {
    return this.currentState;
  }

  transition(event: string, payload: unknown = {}): boolean {
    const currentStateConfig = this.states[this.currentState];
    const transition = currentStateConfig.on?.[event];

    if (!transition) {
      console.warn(
        `Invalid transition: ${this.currentState} -> ${event}. ` +
          `Allowed: ${this.getAllowedTransitions().join(", ")}`,
      );
      return false;
    }

    const targetState: TState =
      typeof transition === "object" ? transition.target : transition;

    if (typeof transition === "object" && transition.guard) {
      if (!transition.guard(this.context, payload)) {
        console.log(
          `Guard prevented transition: ${this.currentState} -> ${event}`,
        );
        return false;
      }
    }

    // exit old state
    currentStateConfig.exit?.(this.context, payload);

    // swap
    const previousState = this.currentState;
    this.currentState = targetState;

    // transition action
    if (typeof transition === "object") {
      transition.action?.(this.context, payload);
    }

    // entry new state
    this.states[targetState].entry?.(this.context, payload);

    // notify
    this.notifyListeners({
      previousState,
      currentState: targetState,
      event,
      payload,
      context: this.context,
    });

    return true;
  }

  private notifyListeners(change: {
    previousState: TState;
    currentState: TState;
    event: string;
    payload: unknown;
    context: TCtx;
  }): void {
    for (const listener of this.listeners) listener(change);
  }

  onChange(listener: ChangeListener<TCtx, TState>): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  can(event: string): boolean {
    return !!this.states[this.currentState].on?.[event];
  }

  getAllowedTransitions(): string[] {
    return Object.keys(this.states[this.currentState].on ?? {});
  }

  reset(): void {
    const previousState = this.currentState;
    this.currentState = this.initialState;
    this.notifyListeners({
      previousState,
      currentState: this.initialState,
      event: "RESET",
      payload: {},
      context: this.context,
    });
  }
}
