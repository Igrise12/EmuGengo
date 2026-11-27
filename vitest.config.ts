import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['app/src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts', 'desktop/**/*.test.ts'] },
});
