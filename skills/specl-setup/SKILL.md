---
name: specl-setup
description: Set up specl in a repository that does not have it yet, or repair a broken setup. Use when asked to add specs, acceptance criteria tracking, a traceability gate or spec-driven development to a repo, when `specl.config.*` is missing, or when importing existing OpenSpec or Spec Kit specs.
---

# Set up specl

specl keeps what the repository must do as specs with stable criterion IDs, and proves each
criterion with a test, a recipe or an attested manual check. Setup takes one command and a few
choices.

## Steps

1. Check whether it is already set up: look for `specl.config.ts` or `specl.config.json` and a
   `specs/` directory. If both exist, run `npx specl status` and stop here.

2. Install it. Use the repository's package manager:

   ```sh
   npm install --save-dev @punitarani/specl   # or: pnpm add -D, yarn add -D, bun add -d
   ```

   A repository without Node tooling can run every command as `npx @punitarani/specl <command>` instead.

   If the repository runs tools another way, such as `pnpm exec`, `bunx` or a task-runner target,
   set `command` in the config first (`"command": "pnpm exec specl"`). init then writes that
   command into AGENTS.md, the skills, the hook and the CI workflow.

3. Initialize:

   ```sh
   npx specl init --ci
   ```

   This writes the config, a starter spec in `specs/`, a block in `AGENTS.md`, the `specl-*` skills
   and `.github/workflows/specl.yml`. It never overwrites a file that exists, and it is safe to run
   again. Leave out `--ci` when the repository does not use GitHub Actions. Add `--guard` to
   install a Claude Code hook that blocks edits to generated files.

4. Make the test runner write JUnit XML, and point the config at it. The gate reads test results
   from JUnit, so this is what turns "a test names the criterion" into "the test passed".

   | Runner     | How                                                                                               |
   | ---------- | ------------------------------------------------------------------------------------------------- |
   | Vitest     | `vitest run --reporter=default --reporter=junit --outputFile.junit=reports/junit.xml`             |
   | Jest       | `jest --reporters=default --reporters=jest-junit` with `JEST_JUNIT_OUTPUT_DIR=reports`            |
   | Playwright | `playwright test --reporter=list,junit` with `PLAYWRIGHT_JUNIT_OUTPUT_FILE=reports/junit-e2e.xml` |
   | pytest     | `pytest --junitxml=reports/junit.xml`                                                             |
   | Go         | `gotestsum --junitfile reports/junit.xml`                                                         |

   Then set `junit` in the specl config to the matching glob, such as `['reports/junit*.xml']`.

5. If the repository already has specs from another tool, import them instead of rewriting them:

   ```sh
   npx specl import openspec     # reads openspec/specs/*/spec.md
   npx specl import speckit      # reads specs/*/spec.md
   ```

   Imported criteria start as `draft`. Open each generated `specs/*.specl.yaml`, set `scope` to the
   code the spec governs, and delete the starter `specs/example.*` files.

6. Verify the setup:

   ```sh
   npx specl compile && npx specl gate
   ```

   Both must exit 0. A fresh setup passes because every starter criterion is a draft.

7. If the repository formats Markdown or JSON (Prettier, oxfmt, Biome), add `specs/generated/` to
   the formatter's ignore list. A reformatted generated file no longer matches its source, and the
   gate reports it as stale.

8. Tell the person what you set up, and that `specs/generated/` and `specs/attestations/` are meant
   to be committed while `.specl/` is not.

## Repositories that are not TypeScript, and monorepos

- specl needs Node 22 or later to run, and nothing else from the Node world. In a Python, Go or
  other repository, run every command as `npx @punitarani/specl <command>`, write specs as `*.specl.yaml`,
  and give data models as inline JSON Schema. Test names carry the ID with underscores where the
  language needs it: `def test_cart_001_adds_an_item():` in Python (a known ID links in any
  case, so pep8-naming needs no exception),
  `func TestCART_001_AddsAnItem(t *testing.T)` in Go.
- In a monorepo, prefer one project at the root. Point `specs` and `junit` at every package, such
  as `packages/*/specs/**/*.specl.ts` and `services/*/reports/junit.xml`. Write each `scope` as a
  path from the root, and give each package its own ID prefix.
- Use one project per package when packages are released and reviewed separately, or tested one
  at a time by a task runner. Put a config in each package, list the packages in a root
  `specl.workspace.json` (`{ "projects": ["packages/*"] }`), and run `npx specl compile` at the
  root. IDs must then be unique across packages; give each package its own prefix.
- The workflow written by `--ci` installs and tests with npm. Replace those two steps with the
  repository's own install and test commands, keep `specl record --` in front of the test command,
  and keep the `specl gate` step.
- With a task runner that caches test results (Nx, Turborepo and others), run the tests through
  `specl record` and declare `<report>.specl.json` as an output next to the report. See "Task
  runners" in the README. Do not set `checkFreshness: false` for this.

## If something fails

- `import-not-allowed`: a spec file imports something outside the allowlist. Move logic out of the
  spec, or add the package to `allowImports` in the config.
- `No spec files match ...`: the `specs` globs in the config do not match where the spec files
  are, or the command ran in the wrong directory. Run it from the directory that holds the config,
  or pass `--cwd <dir>`.
- TypeScript cannot resolve `specl` in a spec file: specl is not installed as a dev dependency.

## Next

Use the `specl-spec` skill to write the first real spec.
