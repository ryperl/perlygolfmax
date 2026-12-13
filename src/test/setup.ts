import { afterEach } from 'vitest';

// Most `.test.ts` files run in the faster node environment, which has no document. The DOM matchers and React
// Testing Library cleanup load only where a DOM exists: every `.test.tsx` and any `.test.ts` that opts into jsdom.
if (typeof document !== 'undefined') {
  await import('@testing-library/jest-dom/vitest');
  const { cleanup } = await import('@testing-library/react');
  afterEach(cleanup);
}
