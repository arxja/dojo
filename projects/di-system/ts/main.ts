export type Lifetime = 'singleton' | 'transient';

export type Token<T = unknown> =
  | string
  | symbol
  | (abstract new (...args: never[]) => T);

export type Factory<T> = (container: DIContainer) => T;

export interface RegisterOptions {
  lifetime?: Lifetime;
}

export interface RegisterClassOptions {
  lifetime?: Lifetime;
  deps?: Token[];
}

interface Registration<T = unknown> {
  factory: Factory<T>;
  lifetime: Lifetime;
}

export class DIContainer {
  private readonly registrations = new Map<Token, Registration>();
  private readonly instances = new Map<Token, unknown>();
  private readonly resolving = new Set<Token>();

  register<T>(
    token: Token<T>,
    factory: Factory<T>,
    options: RegisterOptions = {},
  ): this {
    this.registrations.set(token, {
      factory,
      lifetime: options.lifetime ?? 'singleton',
    });
    return this;
  }

  registerValue<T>(token: Token<T>, value: T): this {
    this.registrations.set(token, {
      factory: () => value,
      lifetime: 'singleton',
    });
    return this;
  }

  registerClass<T>(
    token: Token<T>,
    Class: new (...args: any[]) => T,
    options: RegisterClassOptions = {},
  ): this {
    const deps = options.deps ?? this.getParamNames(Class);

    this.registrations.set(token, {
      factory: (container) => {
        const args = deps.map((dep) => container.resolve(dep));
        return new Class(...args);
      },
      lifetime: options.lifetime ?? 'singleton',
    });
    return this;
  }

  resolve<T>(token: Token<T>): T {
    if (this.resolving.has(token)) {
      throw new Error(`Circular dependency detected: ${String(token)}`);
    }

    const registration = this.registrations.get(token);
    if (!registration) {
      throw new Error(`No registration found for: ${String(token)}`);
    }

    if (registration.lifetime === 'singleton' && this.instances.has(token)) {
      return this.instances.get(token) as T;
    }

    this.resolving.add(token);
    try {
      const instance = (registration.factory as Factory<T>)(this);
      if (registration.lifetime === 'singleton') {
        this.instances.set(token, instance);
      }
      return instance;
    } finally {
      this.resolving.delete(token);
    }
  }

  has(token: Token): boolean {
    return this.registrations.has(token);
  }

  clearInstances(): void {
    this.instances.clear();
  }

  private getParamNames(func: Function): string[] {
    const source = func.toString();
    const match =
      source.match(/constructor\s*\(([^)]*)\)/) ??
      source.match(/function\s*[^(]*\(([^)]*)\)/);

    if (!match?.[1]) return [];

    return match[1]
      .split(',')
      .map((part) => part.trim())
      .map((part) => part.split('=')[0]!.trim())
      .filter((part) => part.length > 0);
  }
}