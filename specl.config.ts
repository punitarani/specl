import { defineConfig } from 'specl';

export default defineConfig({
  specs: ['specs/**/*.specl.{ts,md}'],
  tests: ['test/**/*.test.ts'],
  // Written by Vitest (see vitest.config.ts). `gate --run` runs `test`, then once per Break.
  junit: ['.specl/junit.xml'],
  test: 'pnpm exec vitest run {files}',
  // RUNTIME-001 and RUNTIME-002 need Bun. CI's bun job runs `gate --strict --run --tier bun`.
  tiers: ['bun'],
});
