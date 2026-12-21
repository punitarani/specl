---
name: specl
description: Plan, build and prove a change in a repository that uses specl. Use when someone describes a feature, bug fix or requirement to build, before editing code that a spec governs, when writing tests for rules, when finishing a task or opening a pull request, or when `specl gate` or `specl ready` fails.
---

# Plan, build and prove with specl

A spec is a plan written before the code and proven after it. A Markdown spec,
`specs/<capability>.specl.md`, holds the rules (each with a stable ID, one statement, a Proof and,
for risky rules, a Break), the decisions they rest on, the build order and the open questions. The
gate decides whether each rule is proven, from the sources. You run the checks and report what they
say; you do not decide the answer.

## 1. Plan

1. Find where the behavior belongs: `npx specl context --all` lists every rule. Extend the spec of
   that capability, or start `specs/<capability>.specl.md`:

   ```markdown
   ---
   spec: invoices
   owners: [billing-team]
   code: [src/billing/**]
   ---

   # Invoices

   One invoice per account per month.
   Out of scope: payment collection.

   ## Decisions

   - **Round once, at the total.** Rounding each line loses cents. Rejected: per-line rounding.
   - [ ] **Credit notes as separate documents?** Not decided yet.

   ## Rules

   ### round-at-total: Only the total is rounded

   The invoice SHALL round its total to cents once, after summing unrounded line items.

   | lines        | total |
   | ------------ | ----- |
   | 0.004, 0.004 | 0.01  |

   Proof: planned (step 1)
   Risk: high
   Rests on: Round once, at the total

   ## Build order

   1. [ ] Totals: round-at-total

   ## Open questions

   - [ ] Credit notes in the same month? Not blocking.
   ```

2. One rule per observable behavior. State what is seen from outside, not how the code does it.
   One outcome per rule: if the title needs "and", split it. Include the unhappy paths. Read the
   code before you describe existing behavior, and write down what it does.
3. A rule's ID is `<spec>#<slug>`. Never reuse or rename a slug: tests and history refer to it.
4. Every new rule says `Proof: planned (step <n>)` and is in that build step. A `Risk: high` rule
   needs a Break (below). Record a choice that shaped the rules as a decision; `Rests on:` links it.
5. Run `npx specl ready` and fix every error. Show the person the plan and let them decide the open
   decisions. A plan pull request changes specs only.

## 2. Build

1. Before editing a file, run `npx specl context <file>`: the rules that govern it, with their
   Proofs, Breaks, decisions and open questions. If the work has no rule, plan it first.
2. Write the tests first. Point each rule at them: `Proof: tests/test_totals.py > test_rounds_once`
   (file, then the test name as the runner reports it: `Class::test`, `describe > it`, or the name).
   A test that asserts nothing, or is skipped, is not proof.
3. For a risky rule, write the bug a weak test would miss as a Break:
   ``Break: src/billing/totals.py `round(sum(lines), 2)` -> `sum(round(x, 2) for x in lines)` ``.
   The old text must occur once in the file. Never put a Break in a test or a spec.
4. Implement until the tests pass, then tick the build step (`1. [x]`).

## 3. Prove

1. Set `test` in the config to the command that runs the tests and writes JUnit, with `{files}`
   where the test files go. Then run:

   ```sh
   npx specl gate --strict --run
   ```

   It runs the tests once, then plants each changed Break, runs the linked tests, and restores
   every byte. It writes `.specl/report.md`; put it in the pull request.

2. Work through everything that is not `proven`:

   | You see                    | Do this                                                                            |
   | -------------------------- | ---------------------------------------------------------------------------------- |
   | failed, a Break not caught | The tests miss the bug. Strengthen the assertion; never weaken the Break.          |
   | failed, crashed the tests  | The test failed with an error, not an assertion. Assert the value the rule states. |
   | unproven, no test matches  | The Proof names a test that has no result. The message names the closest test.     |
   | unverified, Break not run  | Run `npx specl gate --run`.                                                        |
   | stale                      | Code or tests changed after the tests ran. Run the gate with `--run` again.        |
   | `break-stale`              | The code moved. Update the Break's old text to the current code.                   |
   | `ready-*`, `spec-invalid`  | Fix the spec as the message says.                                                  |

3. Read every drift finding and answer it:
   - `weakened`: a rule lost a Break, Proof or example row, had its Risk lowered, or was removed.
     The spec's owners review it. Say why in the rule's `Reason:`; that records it, it never
     silences it. Never weaken a rule to pass.
   - `amended`: an active rule was reworded. Restore it, or, if a person agreed, write why in
     `Reason:`. Never invent a reason.
   - `scope`: code a rule governs changed and its tests did not. Say whether the tests cover it.
4. Report: the verdict line, any manual checks that need a person, each drift finding with your
   answer, and `.specl/report.md`. Never report success while the gate exits non-zero.

## Never

- Edit `.specl/`, `specs/generated/` or `specs/attestations/`, or run `specl attest` yourself.
- Weaken, reword or delete a rule, a Proof or a Break to make a check pass. If a rule is wrong,
  say what you would change it to and stop.
- Rename a test away from its Proof, or mark a failing test skip.

## Specs in TypeScript, YAML or JSON

0.x specs still work: `reference.md` in this directory has every field. Criteria there are proven
by tests that carry the ID in their name, such as `it('CART-001: adds an item')`.
`npx specl import specl` converts them to Markdown with the same IDs, and keeps any spec that
Markdown cannot hold whole (models, machines, drafts), saying why.
