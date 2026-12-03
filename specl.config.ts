import { defineConfig } from 'specl';

export default defineConfig({
  specs: ['specs/**/*.specl.ts'],
  tests: ['test/**/*.test.ts'],
  // Written by `pnpm test`. See vitest.config.ts.
  junit: ['.specl/junit.xml'],
});
