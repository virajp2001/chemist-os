import { vi, type Mock } from 'vitest';

/**
 * Auto-mocking Prisma client: any `prisma.<model>.<method>` is a vi.fn(),
 * created on first access. `$transaction(fn)` runs `fn` with the same mock,
 * so code inside transactions is exercised too.
 */
type ModelMock = Record<string, Mock>;

const models = new Map<string, ModelMock>();

function modelMock(name: string): ModelMock {
  let model = models.get(name);
  if (!model) {
    const fns = new Map<string, Mock>();
    model = new Proxy({} as ModelMock, {
      get(_target, method: string) {
        if (!fns.has(method)) fns.set(method, vi.fn());
        return fns.get(method);
      }
    });
    models.set(name, model);
  }
  return model;
}

export const prismaMock: Record<string, ModelMock> & {
  $transaction: <T>(fn: (tx: unknown) => Promise<T>) => Promise<T>;
  $queryRaw: Mock;
} = new Proxy({} as never, {
  get(_target, prop: string) {
    if (prop === '$transaction') return async (fn: (tx: unknown) => unknown) => fn(prismaMock);
    if (prop === '$queryRaw') return queryRaw;
    if (prop === 'then') return undefined; // not a promise
    return modelMock(prop);
  }
});

const queryRaw = vi.fn();
