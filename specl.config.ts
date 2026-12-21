import { defineConfig } from 'specl';

export default defineConfig({
  specs: ['specs/**/*.specl.{ts,md}'],
  tests: ['test/**/*.test.ts'],
  // Written by `pnpm test`. See vitest.config.ts.
  junit: ['.specl/junit.xml'],
  // RUNTIME-001 and RUNTIME-002 need Bun. CI's bun job runs `gate --strict --run --tier bun`.
  tiers: ['bun'],
});
