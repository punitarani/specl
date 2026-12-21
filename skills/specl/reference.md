# Spec format reference

The same contract can be written in TypeScript, YAML or JSON. TypeScript gives type checking of
state and event names. All three compile to the same JSON, described by
`node_modules/@punitarani/specl/schema/spec.schema.json`.

## A complete spec

```ts
// specs/checkout.specl.ts
import { defineMachine, defineSpec } from '@punitarani/specl';
import { Order } from '../src/checkout/order.schema.ts';

const checkout = defineMachine({
  initial: 'cart',
  states: {
    cart: { on: { CHECKOUT: 'payment' } },
    payment: { on: { PAY_OK: 'paid', PAY_FAILED: 'cart' } },
    paid: { type: 'final' },
  },
});

export default defineSpec({
  id: 'checkout',
  title: 'Checkout',
  summary: 'Shoppers pay for the items in their cart.',
  intent: './checkout.md',
  links: { prd: ['PRD-007'], adr: ['ADR-003'] },
  scope: ['src/checkout/**'],
  models: { Order },
  machines: { checkout },
  criteria: [
    {
      id: 'CHK-001',
      title: 'A successful payment completes the order',
      given: 'a cart with at least one item',
      when: 'the payment succeeds',
      then: ['the order is marked paid', 'a receipt is sent'],
      verify: {
        kind: 'model',
        machine: 'checkout',
        transitions: [{ from: 'payment', event: 'PAY_OK' }],
      },
    },
    {
      id: 'CHK-002',
      title: 'Totals never go negative',
      shall: 'The system shall never produce an order total below zero.',
      verify: { kind: 'property', invariant: 'total >= 0 for any cart and any discounts' },
    },
    {
      id: 'CHK-003',
      title: 'The health endpoint answers',
      text: 'GET /health returns 200 while the service is up.',
      verify: {
        kind: 'recipe',
        steps: [{ run: 'curl -fsS localhost:3000/health', expect: { stdoutIncludes: 'ok' } }],
      },
    },
    {
      id: 'CHK-004',
      title: 'The receipt email looks right',
      status: 'draft',
      text: 'The receipt email shows the logo, the items and the total.',
      verify: {
        kind: 'manual',
        steps: ['Place a test order', 'Open the receipt email'],
        expected: 'Logo, items and total are visible and aligned.',
      },
    },
  ],
});
```

The same spec in YAML starts like this:

```yaml
# specs/checkout.specl.yaml
# yaml-language-server: $schema=https://unpkg.com/@punitarani/specl/schema/spec.source.schema.json
id: checkout
title: Checkout
scope: [src/checkout/**]
criteria:
  - id: CHK-001
    title: A successful payment completes the order
    given: a cart with at least one item
    when: the payment succeeds
    then: [the order is marked paid, a receipt is sent]
    verify: test
```

Once a YAML spec declares machines, point its first line at
`generated/schema/<spec id>.schema.json` instead: `specl compile` writes it with the spec's own
machine, state and event names, so the editor completes and checks them.

## Spec fields

| Field        | Required | Meaning                                                                                                                                                                                                     |
| ------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`         | yes      | Lowercase and unique: `checkout`, `user-auth`, `user_auth`.                                                                                                                                                 |
| `title`      | yes      | Name of the capability.                                                                                                                                                                                     |
| `summary`    | no       | One sentence on what it does.                                                                                                                                                                               |
| `intent`     | no       | Path to the Markdown that explains why, relative to the spec file.                                                                                                                                          |
| `links`      | no       | `prd`, `adr` and `other`: lists of URLs, file paths, or document IDs. A document ID is the `id` in the YAML front matter of a Markdown file under `docs/`; its `status` is shown when it is not `accepted`. |
| `scope`      | no       | Globs of the code this spec governs. Criteria inherit it.                                                                                                                                                   |
| `labels`     | no       | Labels every criterion of this spec carries, such as `[checkout]`. Lowercase letters, digits, `.`, `_`, `-`.                                                                                                |
| `outOfScope` | no       | What this spec deliberately does not cover, so a reviewer does not ask for it.                                                                                                                              |
| `models`     | no       | Named data shapes: Standard JSON Schema library schemas, or plain JSON Schema.                                                                                                                              |
| `machines`   | no       | Named state machines.                                                                                                                                                                                       |
| `criteria`   | yes      | At least one criterion.                                                                                                                                                                                     |

## Criterion fields

| Field          | Required | Meaning                                                                                                           |
| -------------- | -------- | ----------------------------------------------------------------------------------------------------------------- |
| `id`           | yes      | Prefix and number: `CHK-001`; `chk-001` and `chk_001` compile to it. Unique, never reused.                        |
| `title`        | yes      | One line a person can scan.                                                                                       |
| `status`       | no       | `active` (default), `draft` (listed, not gated) or `deprecated` (ignored, ID stays taken).                        |
| statement      | yes      | Exactly one form, see below.                                                                                      |
| `verify`       | yes      | How it is proven, see below.                                                                                      |
| `scope`        | no       | Overrides the spec scope for this criterion.                                                                      |
| `labels`       | no       | Groups it for `gate --label`, added to the spec labels. Removing one from an active criterion is an amendment.    |
| `links`        | no       | Same shape as the spec links.                                                                                     |
| `changeReason` | no       | Why this active criterion was last reworded, rescoped or made inactive. Must be new in the change that amends it. |
| `rationale`    | no       | Why this must hold: the risk or decision behind it. Shown to reviewers, not fingerprinted.                        |
| `notes`        | no       | Clarifications for the reader. Not part of what is checked.                                                       |

`test`, `property` and `model` take `cases`: variants that each need their own passing result,
such as `verify: { kind: test, cases: [sqlite, postgres] }`. A result covers a case when its name
holds both the ID and the case as a separate word, which is how pytest (`test_x[sqlite]`),
`it.each`, Go subtests (`TestX/sqlite`) and JUnit 5 name parameters already. A case with no result
leaves the criterion `linked`.

When many criteria share one list (every adapter of a port, every supported release), declare it
once in the config `caseSets` and name it: `verify: { kind: test, caseSet: drivers }`. A set is a
list, `{ cases, changeReason }`, or read from a file the repository already keeps:
`{ file: .github/workflows/ci.yml, key: jobs.test.strategy.matrix.python }` (JSON, YAML, or text
with one case per line; YAML values stay text, so `3.10` is `3.10`). A case added to the set is
required by every criterion that names it. Removing a case is an amendment: the set needs a
`changeReason` that is new in the change.

`test`, `property`, `model` and `recipe` take `tier`: the slower tier, listed in the config
`tiers`, whose run proves the criterion, such as `nightly`. The pull request gate reports it as
`deferred`; `specl gate --tier nightly` gates it. A tier the config does not list is an error.

### Statement forms

| Form            | Fields                                                                       |
| --------------- | ---------------------------------------------------------------------------- |
| Given/When/Then | `when` and `then` required, `given` optional. Each takes a string or a list. |
| EARS            | `shall` required. Optional conditions: `where`, `while`, `when`, `if`.       |
| Free text       | `text`.                                                                      |

### Verify kinds

| `verify`                                                           | Proof the gate accepts                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `'test'` or `{ kind: 'test', level? }`                             | A passing test whose name contains the ID. `level` is `unit`, `integration` or `e2e`.                                                                                                                                                                                    |
| `'property'` or `{ kind: 'property', invariant? }`                 | A passing property-based test whose name contains the ID.                                                                                                                                                                                                                |
| `{ kind: 'model', machine, transitions: [{ from, event }] }`       | A passing test whose name contains the ID. The transitions say what the test must drive. Unknown machines and transitions are rejected; whether the test drives them is for review.                                                                                      |
| `{ kind: 'recipe', steps: [{ run, name?, timeoutMs?, expect? }] }` | Every step exits as expected when `specl run` or `specl gate --run` runs it. `expect` takes `exitCode` (default 0), `stdoutIncludes` and `stdoutMatches`, a regular expression in which `^` and `$` match one line. A step is stopped after `timeoutMs` (default 60000). |
| `{ kind: 'manual', steps, expected }`                              | An attestation recorded by a person with `specl attest`. It goes stale when the criterion or the code in its scope changes.                                                                                                                                              |

## Machines

```ts
const machine = defineMachine({
  initial: 'idle',
  states: {
    idle: { on: { START: 'running' } },
    running: { on: { FINISH: 'done', FAIL: 'idle' }, description: 'Work in progress.' },
    done: { type: 'final' },
  },
});
```

Machines are flat and deterministic: one target per event. The object is also a valid XState v5
config. To reuse an existing XState machine, wrap it: `machines: { order: fromXState(orderMachine) }`.
List the paths a model-based test should drive with `npx specl paths <spec-id> <machine>`.

## Naming tests

A test claims a criterion by carrying its ID in its name:

```ts
it('CHK-001: a successful payment completes the order', () => { ... });
```

Languages whose test names cannot hold a hyphen use an underscore: `def test_chk_001_payment():`
in Python, `func TestCHK_001_Payment(t *testing.T)` in Go. A known ID links in any case, so
Python names can stay lowercase for pep8-naming; a lowercase token that names no criterion is
ignored rather than reported. The name may go on after the ID, also
with a number: `test_CHK_001_3_items`. `it.todo`, `it.skip` and similar markers do not count as
proof.

A passing result counts for the code it was recorded on. If a file in the criterion's `scope`, or
a test file that names it, changes after the test report was written, the criterion is `stale`
until the tests run again. Keep `scope` to the code the criterion really governs.
