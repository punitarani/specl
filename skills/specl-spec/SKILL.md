---
name: specl-spec
description: Write or change a specl spec. Use when someone describes a feature, behavior, bug fix or requirement to build and it should be captured as acceptance criteria before code is written, or when asked to add, edit, split or retire criteria in a `*.specl.ts`, `*.specl.yaml` or `*.specl.json` file.
---

# Write a spec

A spec states what a capability must do as a list of acceptance criteria. Each criterion has a
stable ID, one checkable statement, and a declared way to prove it. Prose about why belongs in the
Markdown file the spec links to as `intent`, not in the spec.

Read `reference.md` in this skill's directory for every field and a complete example.

## Steps

1. Find where the behavior belongs. Read `specs/generated/INDEX.md`. Extend an existing spec when
   the behavior is part of that capability. Create `specs/<capability>.specl.ts` when it is new.

2. Write the intent first, in `specs/<capability>.md`: who needs this, why, and what is out of
   scope. A few sentences are enough. If the person gave you a PRD or an issue, link it under
   `links` instead of copying it.

3. Write one criterion per observable behavior.
   - Pick the next unused number for the spec's prefix, such as `CART-004`. Never reuse or renumber
     an ID: tests, evidence and history refer to it.
   - Use `given` / `when` / `then` for behavior with a trigger. Use `shall` for rules that always
     hold. Use `text` only when neither fits.
   - State what is observed from outside, not how the code does it. "The cart shows one item", not
     "the items array has length 1".
   - One outcome per criterion. If the title needs "and", split it.
   - Include the unhappy paths: invalid input, missing data, failures of things it depends on.
   - Read the code before you describe existing behavior. Write down what it does, including the
     surprising parts. When the code is wrong, keep the criterion and let its failing test show it.

4. Choose how each criterion is proven with `verify`:

   | Use                       | When                                                                                                |
   | ------------------------- | --------------------------------------------------------------------------------------------------- |
   | `'test'`                  | An automated example test can show it. The default choice.                                          |
   | `'property'`              | It must hold for all inputs: totals never negative, encode then decode returns the input.           |
   | `{ kind: 'model', ... }`  | It is a step in a workflow or lifecycle that has a state machine in the spec.                       |
   | `{ kind: 'recipe', ... }` | It is checked by running commands against something running: a health endpoint, a CLI, a migration. |
   | `{ kind: 'manual', ... }` | Only a person can judge it: visual polish, a real device, an external account. Keep these rare.     |

5. Model what has shape instead of describing it.
   - Data shapes go in `models`, as schemas imported from the code (Zod, Valibot, ArkType) or as
     JSON Schema. Import the real schema so the spec cannot drift from it.
   - When the schema cannot be imported, for example in a Python repository, add a `property`
     criterion whose test checks that the code accepts exactly what the model allows. The test
     reads the model from `specs/generated/<capability>.json`.
   - Workflows and lifecycles go in `machines` with `defineMachine`. Never draw a diagram by hand:
     the Mermaid diagram is generated from the machine.

6. Set `scope` to the globs of the code this spec governs, such as `['src/cart/**']`. Drift
   detection and `specl context` depend on it.

7. Mark new criteria `status: 'draft'` unless you are implementing them in the same change. Drafts
   are listed but do not fail the gate, so a spec can be reviewed and merged before the code.

8. Compile and fix every problem it reports:

   ```sh
   npx specl compile
   ```

   Then read `specs/generated/<capability>.md` as a reviewer would. If a criterion is unclear
   there, rewrite it.

9. Show the person the readable view and ask them to confirm the criteria before implementing.

## Rules

- A spec file holds declarations only. It may import specl, relative files and the packages in
  `allowImports`. Do not put functions or logic in it.
- Do not edit anything in `specs/generated/`. It is rebuilt from the sources.
- Changing what an active criterion demands is a change to the contract. Make it its own commit or
  pull request, ahead of the code, so a person reviews it on its own. Rewording, rescoping or
  deactivating an active criterion needs a new `changeReason` that says why, or the gate fails.
- Give a criterion a `rationale` when the reason it must hold is not obvious: the risk, the
  incident or the decision behind it. Reviewers read it. Link the ADR or PRD; an active criterion
  that rests only on a `proposed` record gets a `decision-not-accepted` warning.
- To retire a criterion, set `status: 'deprecated'` with a `changeReason`. Delete it, if at all,
  in a later change. Never reuse its ID.

## Next

Use the `specl-implement` skill to build against the spec.
