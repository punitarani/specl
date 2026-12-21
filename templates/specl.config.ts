import { defineConfig } from '@punitarani/specl';

export default defineConfig({
  // Spec sources. Markdown, TypeScript, YAML and JSON specs all compile to the same contract.
  specs: ['specs/**/*.specl.{md,ts,json,yaml,yml}'],
  // JUnit XML written by your test runner. The gate reads test results from these files.
  junit: ['reports/junit*.xml'],
  // How the tests run. `gate --run` runs it, then once per Break with {files} = the linked tests.
  // test: 'npx vitest run --reporter=junit --outputFile=reports/junit.xml {files}',
});
