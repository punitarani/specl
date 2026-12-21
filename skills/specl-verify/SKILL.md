---
name: specl-verify
description: Verify that work in a specl repository meets its specs before handing it off. Use when finishing a task, before opening or updating a pull request, when asked whether the code matches the spec, when `specl gate` fails in CI, or when asked to run recipes or check drift.
---

# Verify against the specs

Verification answers one question for each criterion: is it proven on this commit? You run the
checks and report what they say. You do not get to decide the answer.

## Steps

1. Run the tests so they write JUnit XML, through `specl record` so the report is bound to the
   content it ran on:

   ```sh
   npx specl record -- <the repository's test command>
   ```

   If no JUnit report is configured, see the table in the `specl-setup` skill.

2. Run the strict gate, with recipes:

   ```sh
   npx specl gate --strict --run
   ```

   Add `--junit "<glob>"` if the config does not already list the JUnit reports. The command
   rebuilds the contract from the spec sources, checks the generated files are current, links
   tests to criteria, runs every recipe, reads attestations, checks drift, and writes:
   - `.specl/evidence.json`: the verdict per criterion, for tools.
   - `.specl/report.md`: the same, readable. Use it in the pull request description.

3. Work through everything that is not `passed` or `draft`.

   | You see                                   | Do this                                                                                                                                                                                                               |
   | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | `failed`                                  | Fix the code. Read the failing test name or recipe step in the reason.                                                                                                                                                |
   | `unlinked`, `skipped`                     | Write or enable the test. Keep the criterion ID in its name.                                                                                                                                                          |
   | `linked`                                  | Test results are missing. Check the JUnit path and that the tests ran. With `cases`, a case has no passing result yet.                                                                                                |
   | `deferred`                                | Proven in a slower tier, such as nightly. Not gated here. Never move a criterion to a tier to get past the gate: that is an amendment. `tier-unproven` or `tier-overdue` means the tier run has not proven it lately. |
   | `stale` on a test                         | The code or a test changed after the tests ran. Run them again through `specl record`, then the gate. Never touch or copy a report to make it fresh.                                                                  |
   | `unverified` or `stale` on a recipe       | `npx specl run <id>`, then read its output.                                                                                                                                                                           |
   | `unverified` or `stale` on a manual check | Ask a person. Give them the steps from `specs/generated/<spec>.md` and the command `npx specl attest <id> --pass --by <name>`. Do not attest yourself.                                                                |
   | `generated-stale`                         | `npx specl compile`, and include the regenerated files in the change.                                                                                                                                                 |
   | `unknown-criterion`                       | A test names an ID that no spec has. Fix the typo, or remove the link if the criterion was retired.                                                                                                                   |
   | `no-specs`                                | No spec file matches the config's `specs` globs. Run from the project directory, or fix the globs.                                                                                                                    |
   | `spec-invalid` and other compile errors   | Fix the spec source as the message says.                                                                                                                                                                              |

   A criterion passes when any test that names it passes, so `passed` is only as strong as those
   tests. Before you report, open the tests for each criterion you touched and check that every
   `then` line, and each case a `shall` names, has an assertion.

   A `weak-proof` warning means a linked test looks weaker than its criterion: no assertion that
   can fail, no property-based test for a `property` criterion, or no event for a `model`
   criterion. Strengthen the test; do not silence the warning.

   For a criterion where a weak test would be costly, show the tests catch a real bug: save the
   bug as a patch of the code and run `specl planted <patch> --criterion <id> -- <test command>`.
   It must print `planted bug caught`. Never put the bug in the test or the spec.

4. Read the drift findings. Each is a real question, so answer it instead of silencing it.
   - `drift-scope`: code a criterion governs changed, but its tests did not. Either the tests
     should cover the change, or the change is a refactor the tests already cover. Say which.
   - `drift-criterion`: a criterion changed, but its tests did not. Update the tests to the new
     wording.
   - `drift-spec-with-code`: an active criterion was reworded, removed or made inactive in the same
     diff as code it governs. Split the spec change into its own pull request, or, if a person
     agreed the change, write why in its `changeReason`. Adding a criterion, or making a draft
     active, is not flagged.
   - `drift-amended`: an active criterion of the base was removed, made inactive, reworded or
     rescoped without a new `changeReason`. This fails the gate. Restore the criterion. If a person
     agreed the change, write why in its `changeReason`; never invent a reason yourself.
   - `drift-retitled`: a title changed. Check the new title still says what the criterion demands.

5. Run the gate again. Repeat until it exits 0.

6. Report to the person:
   - The verdict line, such as `12 criteria: 11 passed, 1 draft`.
   - Any manual checks that still need a person, with their IDs.
   - Any drift findings and your answer to each.
   - Attach or paste `.specl/report.md`.

## When the gate fails only in CI

- CI checks out a shallow clone: drift needs history, so the checkout needs `fetch-depth: 0`.
- CI has no JUnit file: the test step did not write it where the config's `junit` globs look.
- Generated files differ: someone changed a spec without running `specl compile`.

## What you must not do

- Do not edit `.specl/evidence.json`, `specs/generated/` or `specs/attestations/`.
- Do not pass `--allow-spec-change`. It is deprecated, leaves a `waiver-used` warning, and never
  waives `drift-amended`. A `changeReason` a person agreed to is the way to excuse a change.
- Do not report success while the gate exits non-zero. Report what is failing and why.
- Do not change file times or turn off `checkFreshness` to get rid of a `stale` status. Run the
  tests or the recipe again.
