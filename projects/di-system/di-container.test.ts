import { describe, it, expect, beforeEach } from 'vitest';
import { DIContainer } from './ts/main';

describe('DIContainer', () => {
  let container: DIContainer;

  beforeEach(() => {
    container = new DIContainer();
  });

  describe('registerValue', () => {
    it('returns the registered value', () => {
      const config = { apiUrl: 'https://api.example.com' };
      container.registerValue('config', config);
      expect(container.resolve('config')).toBe(config);
    });

    it('returns the same reference on every resolve', () => {
      const config = { a: 1 };
      container.registerValue('config', config);
      expect(container.resolve('config')).toBe(container.resolve('config'));
    });
  });

  describe('register', () => {
    it('calls the factory and returns its result', () => {
      container.register('logger', () => ({ log: () => {} }));
      const logger = container.resolve<{ log: () => void }>('logger');
      expect(typeof logger.log).toBe('function');
    });

    it('defaults to singleton lifetime', () => {
      let count = 0;
      container.register('counter', () => ({ id: ++count }));
      const a = container.resolve('counter');
      const b = container.resolve('counter');
      expect(a).toBe(b);
      expect(count).toBe(1);
    });

    it('creates a fresh instance when lifetime is transient', () => {
      let count = 0;
      container.register('counter', () => ({ id: ++count }), {
        lifetime: 'transient',
      });
      const a = container.resolve('counter');
      const b = container.resolve('counter');
      expect(a).not.toBe(b);
      expect(count).toBe(2);
    });

    it('throws when resolving an unknown token', () => {
      expect(() => container.resolve('missing')).toThrow(
        /No registration found/,
      );
    });
  });

  describe('registerClass', () => {
    class Logger {
      log(msg: string) {
        return msg;
      }
    }

    class UserService {
      constructor(public logger: Logger) {}
      greet(name: string) {
        return this.logger.log(`hi ${name}`);
      }
    }

    it('auto-wires dependencies by constructor parameter name', () => {
      container.registerClass('logger', Logger);
      container.registerClass('UserService', UserService);

      const svc = container.resolve<UserService>('UserService');
      expect(svc).toBeInstanceOf(UserService);
      expect(svc.greet('Ada')).toBe('hi Ada');
    });

    it('uses explicit deps when provided', () => {
      container.registerClass('logger', Logger);
      container.registerClass('UserService', UserService, {
        deps: ['logger'],
      });

      const svc = container.resolve<UserService>('UserService');
      expect(svc.logger).toBeInstanceOf(Logger);
    });

    it('supports transient lifetime for classes', () => {
      container.registerClass('logger', Logger, { lifetime: 'transient' });
      const a = container.resolve<Logger>('logger');
      const b = container.resolve<Logger>('logger');
      expect(a).not.toBe(b);
    });

    it('throws when a dependency is not registered', () => {
      container.registerClass('UserService', UserService, {
        deps: ['logger'],
      });
      expect(() => container.resolve('UserService')).toThrow(
        /No registration found/,
      );
    });
  });

  describe('circular dependency detection', () => {
    it('detects direct A -> B -> A cycles', () => {
      container.register('a', (c) => ({ b: c.resolve('b') }));
      container.register('b', (c) => ({ a: c.resolve('a') }));

      expect(() => container.resolve('a')).toThrow(/Circular dependency/);
    });

    it('detects self-referencing cycles', () => {
      container.register('a', (c) => c.resolve('a'));
      expect(() => container.resolve('a')).toThrow(/Circular dependency/);
    });

    it('cleans up the resolving set after a factory throws', () => {
      container.register('a', (c) => {
        c.resolve('b');
        return {};
      });
      container.register('b', (c) => c.resolve('a'));

      expect(() => container.resolve('a')).toThrow();

      container.register('b', () => ({ ok: true }));
      expect(container.resolve('b')).toEqual({ ok: true });
    });
  });

  describe('has', () => {
    it('returns true only for registered tokens', () => {
      container.registerValue('x', 1);
      expect(container.has('x')).toBe(true);
      expect(container.has('y')).toBe(false);
    });
  });

  describe('clearInstances', () => {
    it('forces singletons to be recreated on next resolve', () => {
      let count = 0;
      container.register('c', () => ({ id: ++count }));
      container.resolve('c');
      container.clearInstances();
      container.resolve('c');
      expect(count).toBe(2);
    });
  });
});