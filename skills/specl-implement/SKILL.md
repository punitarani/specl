---
name: specl-implement
description: Implement or change code in a repository that uses specl. Use before editing code under a spec's scope, when asked to build a feature that has a spec, to make draft criteria active, to write tests for acceptance criteria, or to fix code that a criterion governs.
---

# Implement against a spec

The spec says what must be true. Your job is to make it true and prove it. The gate decides
whether you did, from the sources, and you cannot change its verdict by editing generated files.

## Steps

1. Find the criteria that govern your work:

   ```sh
   npx specl context src/checkout/pay.ts      # for specific files
   npx specl context --changed                # for everything changed on this branch
   ```

   Read each listed criterion. For the full picture, open `specs/generated/<spec>.md`. In a
   monorepo with a `specl.workspace.json`, run these from the root: each file is answered by the
   package that holds it, and `specs/workspace/INDEX.md` lists every package's criteria.

   If the work has no criterion, stop and use the `specl-spec` skill first. Do not build behavior
   that no criterion asks for.

2. If you are implementing draft criteria, set their `status` to `'active'` in the spec source and
   run `npx specl compile`. Change nothing else about them.

3. Write the tests first. Get skeletons named by criterion ID:

   ```sh
   npx specl scaffold                         # every criterion no test names yet
   npx specl scaffold CHK-001 CHK-002         # specific ones
   npx specl scaffold --framework pytest      # vitest (default), jest, playwright, pytest
   ```

   Turn each skeleton into a real test. The criterion ID must stay in the test name. Match the
   test to the criterion's `verify` kind:
   - `test`: an example test that sets up the "given", performs the "when" and asserts the "then".
   - `property`: a property-based test (fast-check, Hypothesis) of the stated invariant.
   - `model`: a test that drives the real code through the listed transitions. Get the paths with
     `npx specl paths <spec-id> <machine>`.

   A test that asserts nothing, or that is marked skip or todo, is not proof. Assert the observable
   outcome the criterion states.

4. Run the tests and watch them fail for the right reason.

5. Implement until the tests pass. Use the types and schemas the spec's `models` refer to.

6. Check your work the way CI will:

   ```sh
   npx specl gate
   ```

   Read every line that is not `passed`. Fix the code or the test, then run it again. Repeat until
   it exits 0. If the test runner writes JUnit XML, pass it so results count:
   `npx specl gate --strict --junit "reports/junit*.xml"`.

7. Hand off with the `specl-verify` skill.

## Rules that keep the verdict honest

- Never weaken, reword or delete a criterion to make a check pass. If a criterion is wrong or
  impossible, stop and tell the person what is wrong and what you would change it to.
- Never edit `specs/generated/`. Run `npx specl compile` instead.
- Never write to `specs/attestations/` and never run `specl attest` yourself. An attestation
  records that a person did a manual check.
- Never rename a test to drop its criterion ID, and never mark a failing test skip or todo.
- When code changes inside a criterion's scope, its tests should change or still pass on purpose.
  `specl drift` reports code that moved while its criterion and tests stood still.

## Reading gate statuses

| Status       | Meaning                                                  | What to do                                                    |
| ------------ | -------------------------------------------------------- | ------------------------------------------------------------- |
| `passed`     | Proven.                                                  | Nothing.                                                      |
| `failed`     | A linked test, recipe step or attestation failed.        | Fix the code.                                                 |
| `unlinked`   | No test names the criterion.                             | Write the test, with the ID in its name.                      |
| `skipped`    | The tests that name it are skipped or todo.              | Make them run.                                                |
| `linked`     | A test names it, but no result was supplied.             | Pass `--junit` so results are read.                           |
| `unverified` | A recipe has not run, or a manual check is not attested. | Run `specl run <id>`, or ask a person to do the manual check. |
| `stale`      | Evidence is older than the criterion, the code or tests. | Run the tests or the recipe again, or ask a person to attest. |
| `draft`      | Not gated yet.                                           | Nothing, unless you were asked to implement it.               |
