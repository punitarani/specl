import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { specl: new URL('./src/index.ts', import.meta.url).pathname },
  },
  test: {
    include: ['test/**/*.test.ts'],
    reporters: ['default', 'junit'],
    outputFile: { junit: '.specl/junit.xml' },
  },
});
