import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/index.ts', 'src/cli.ts'],
  format: 'esm',
  platform: 'node',
  target: 'node22',
  // Only the library sources: specs, tests and scripts are type-checked by `pnpm typecheck`.
  tsconfig: 'tsconfig.build.json',
  dts: true,
  clean: true,
});
