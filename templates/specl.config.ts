import { defineConfig } from '@punitarani/specl';

export default defineConfig({
  // Spec sources. TypeScript, YAML and JSON specs all compile to the same contract.
  specs: ['specs/**/*.specl.{ts,json,yaml,yml}'],
  // JUnit XML written by your test runner. The gate reads test results from these files.
  junit: ['reports/junit*.xml'],
});
