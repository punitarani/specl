# specl

Typed specs with stable criterion IDs, and a gate that proves every criterion.

specl keeps what a repository must do as a list of acceptance criteria. Each criterion has an ID
that never changes, one checkable statement, and a declared way to prove it. A deterministic gate
then answers one question per criterion: is it proven on this commit?

It is built for repositories where coding agents write most of the code. Agents get a short index
of what must hold and a command that tells them whether they are done. People get specs they can
read in a pull request and a verdict the agent cannot edit.

```ts
// specs/checkout.specl.ts
import { defineMachine, defineSpec } from '@punitarani/specl';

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
  intent: './checkout.md',
  scope: ['src/checkout/**'],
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
      verify: 'property',
    },
  ],
});
```

```ts
// test/checkout.test.ts
it('CHK-001: a successful payment completes the order', () => { ... });
```

```console
$ npx specl gate --strict
✓ passed     CHK-001  A successful payment completes the order
    1 test passed.
✗ unlinked   CHK-002  Totals never go negative
    No test names CHK-002. Put the ID in a test name.

2 criteria: 1 passed, 1 unlinked

Gate failed. Evidence: .specl/evidence.json. Report: .specl/report.md.
```

## Quick start

```sh
npm install --save-dev @punitarani/specl
npx specl init --ci
```

The package is published as `@punitarani/specl` (npm does not allow the bare name). The command it
installs is `specl`, and spec files may import from either `'@punitarani/specl'` or `'specl'`.

`init` writes a config, a starter Markdown spec, an `AGENTS.md` block, the agent skills and a
GitHub Actions workflow. It never overwrites a file that exists, and it generates nothing: the gate
compiles the specs in memory. Then:

1. Plan a capability in `specs/<name>.specl.md` and run `npx specl ready`.
2. Build it, and point each rule's `Proof:` at the test that proves it.
3. Make the test runner write JUnit XML: list it under `junit` and the command under `test` in the
   config.
4. Run `npx specl gate --strict --run` locally and in CI.

The workflow `init` writes is for GitHub Actions. On another CI system, three steps matter: fetch
the history the drift check compares against (`git fetch origin main`), run the tests through
`specl record -- <test command>`, and run `specl gate --strict --run --base origin/main`.

With a coding agent, the quick start is one sentence: "set up specl". The `specl-setup` skill does
the rest.

## How it works

```mermaid
flowchart LR
  S[specs/*.specl.ts<br/>yaml, json] -->|specl compile| C[specs/generated/<br/>JSON contract, Markdown, index]
  C --> G{specl gate}
  T[test files<br/>named by criterion ID] --> G
  J[JUnit XML] --> G
  R[recipe runs] --> G
  A[attestations<br/>by people] --> G
  D[git diff] -->|drift| G
  G --> E[.specl/evidence.json<br/>.specl/report.md]
```

| Piece          | What it does                                                                                                                                                                     |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Spec contract  | A spec is typed data: criteria, data models, state machines, links to PRDs and ADRs. TypeScript, YAML and JSON compile to the same JSON, described by a published JSON Schema.   |
| Compiler       | Validates every spec, resolves links, and writes the JSON contract, a readable Markdown view with generated Mermaid diagrams, and an index. The output is committed and checked. |
| Trace          | Links tests to criteria by the ID in the test name. Works with any language and framework.                                                                                       |
| Recipes        | Criteria that are checked by running commands: a health endpoint, a CLI, a migration. Each step has a timeout, and a step that hangs is stopped with everything it started.      |
| Attestations   | Criteria only a person can judge. Recorded by name, committed, and stale when the criterion or its code changes.                                                                 |
| Drift          | Flags code that changed under a criterion while its tests did not, and an active criterion that changed together with its code.                                                  |
| Gate           | Recomputes everything from source and writes the evidence record. The command CI runs.                                                                                           |
| Agent adapters | `AGENTS.md` block, five skills, a context lookup, a review brief, test scaffolds, importers for OpenSpec and Spec Kit, an optional Claude Code hook.                             |

## Writing criteria

A criterion is one observable behavior, written in one of three forms:

| Form            | Use it for              | Fields                                           |
| --------------- | ----------------------- | ------------------------------------------------ |
| Given/When/Then | Behavior with a trigger | `when`, `then`, optional `given`                 |
| EARS            | Rules that always hold  | `shall`, optional `where`, `while`, `when`, `if` |
| Free text       | Anything else           | `text`                                           |

and proven in one of five ways:

| `verify`                                  | Proof the gate accepts                                                                                                                                                                                                 |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `'test'`                                  | A passing test whose name contains the ID.                                                                                                                                                                             |
| `'property'`                              | A passing property-based test whose name contains the ID.                                                                                                                                                              |
| `{ kind: 'model', machine, transitions }` | A passing test whose name contains the ID. The transitions say what the test must drive. specl checks that they exist in the machine (a compile error, and a type error in TypeScript), not that the test drives them. |
| `{ kind: 'recipe', steps }`               | Every shell step exits and prints as expected.                                                                                                                                                                         |
| `{ kind: 'manual', steps, expected }`     | A person ran the steps and recorded the result with `specl attest`.                                                                                                                                                    |

A criterion meant for several variants lists them: `verify: { kind: 'test', cases: ['sqlite',
'postgres'] }`. Each case then needs its own passing result whose name holds the ID and the case.
When many criteria share a list, declare it once in the config and name it with `caseSet`:

```json
{
  "caseSets": {
    "drivers": ["sqlite", "postgres"],
    "pythons": { "file": ".github/workflows/ci.yml", "key": "jobs.test.strategy.matrix.python" }
  }
}
```

A set read from a file stays in step with the CI matrix or the supported-versions list it comes
from: a case added there is required by every criterion that names the set, after `specl compile`
(until then the gate fails with `generated-stale`). Removing a case is an amendment, excused only
by a `changeReason` on the set that is new in the diff. See ADR-020.

Proof that only runs nightly, before a release, or against real paid services names a tier from
the config: `verify: { kind: 'test', tier: 'nightly' }`. The pull request gate reports it as
`deferred`, which does not fail, and `specl gate --strict --tier nightly` judges it. That tier run
writes `.specl/tiers/nightly.json`, a record of each criterion it judged. Keep it as a CI artifact
and download it before the pull request gate (or point `tierRecords` at it): a deferred criterion
that no record shows passing as worded now is reported as `tier-unproven`, and one whose newest
passing record is older than `tierMaxAgeDays` (default 7) as `tier-overdue`. Both are warnings
unless `deferredProof` is `error`; the status stays `deferred` either way. See ADR-021.

A test that names a criterion can still assert nothing useful. For the criteria where that matters
most, keep a known bug as a patch and let a recipe prove the tests catch it:
`specl planted specs/planted/PAY-004.patch --criterion PAY-004 -- pytest -k pay_004`. It refuses a
patch that touches tests or specs (or, with `--criterion`, nothing in its scope), runs the command
without the patch first and fails unless that passes, then applies the patch, runs it again, and
restores every touched file byte for byte. It prints `planted bug caught` only when the patched
run fails, so a recipe can `expect: { stdoutIncludes: planted bug caught }`. Put such recipes in a
slower tier: each costs two test runs. See ADR-023.

Labels group criteria across specs, such as a milestone or a feature: `labels: [checkout]` on a
spec applies to each of its criteria, and a criterion can add its own. `specl gate --label checkout`
judges only the criteria with that label, so a branch can show its milestone is done while other
work is still open. It never dodges the rest of the gate: compile errors, stale generated files and
drift errors still fail it, and a label no criterion carries is a usage error. Taking a label off
an active criterion is an amendment. See ADR-022.

A criterion is `active` by default. `draft` criteria are listed but not gated, so a spec can be
reviewed and merged before the code. `deprecated` criteria are ignored and keep their ID taken.

The full format is in [skills/specl-spec/reference.md](skills/specl-spec/reference.md).

## Markdown specs

A spec can also be one Markdown file, `specs/<name>.specl.md`, that holds the plan as well as the
rules: what is built, how, and what is still open (ADR-027).

```markdown
---
spec: invoices
owners: [alice]
code: [src/billing/**]
---

# Invoices

Turns metered usage into one invoice per account per month.
Out of scope: payment collection and tax filing.

## Decisions

- **Round once, at the total.** Line items keep full precision.

## Rules

### round-at-total: Only the total is rounded

The invoice SHALL round its total to cents once, after summing unrounded line items.

| lines                                                                                    | total |
| ---------------------------------------------------------------------------------------- | ----- |
| 0.004, 0.004                                                                             | 0.01  |
| Proof: tests/test_totals.py > test_rounds_once_at_the_total                              |
| Break: src/billing/totals.py `round(sum(lines), 2)` -> `sum(round(x, 2) for x in lines)` |
| Risk: high                                                                               |
| Rests on: Round once, at the total                                                       |

### one-per-month: An account gets at most one invoice per month

The system SHALL issue at most one invoice per account per month.
Proof: planned (step 2)

## Build order

1. [x] Totals: round-at-total
2. [ ] Monthly run: one-per-month

## Open questions

- [ ] Credit notes in the same month: separate document? Not blocking.
```

A rule is `### <slug>: <title>`, a statement, an optional example table, and field lines: `Proof`
(`<file> > <test name>`, a `` `command` ``, or `planned (step <n>)`), `Break` (a planted bug),
`Risk` (`low`, `medium`, `high`), `Tier`, `Labels` (comma-separated), `Rests on` (decisions,
separated by `;`) and `Reason` (why the rule last changed). Its ID is `invoices#round-at-total`; a slug shaped like `cart-001` keeps that
0.x ID. A mistyped field such as `proof:` or `## Rule` fails the compile instead of being dropped.
Each build step labels its rules `step-<n>`, and a planned rule is not gated until its step is
ticked.

A Proof needs no ID in the test name (ADR-029). The gate matches it to JUnit by file and name, as
each runner writes them: `tests/test_totals.py > TestTotals::test_rounds` (pytest's dotted
`classname`), `test/totals.test.ts > totals > rounds once` (Vitest's describe path, or Bun's nested
suites), or the name alone. `test_p` covers every `test_p[...]` case. A Proof that matches nothing
leaves its rule unproven and names the closest test. A Markdown spec's results show three states:
`proven`, `planned` (its step is open) and `unproven`; the evidence keeps the detailed status too.

`specl ready` checks a plan before any code, and runs no tests: every rule has a statement and a
Proof (a test, a command or a planned step), every `Risk: high` rule has a Break, no rule rests on
an undecided decision (`- [ ] **...**`), no open question says it is blocking, every planned rule
is in a build step, and a spec stays under 300 lines and 30 rules. Vague words such as "fast" or
"gracefully" only warn. Run it on a plan PR that changes specs only.

A change that asks less of the code goes to a person (ADR-035). For a Markdown spec, a removed
rule, Break, Proof or example row, a lowered Risk and a rule made planned again are `weakened`
drift warnings that no `Reason` silences: the reason is shown as the record. `specl brief` lists
every changed rule with its old and new wording. `specl init --owner @team` adds `/specs/ @team` to
`.github/CODEOWNERS`; require code-owner review on the default branch so that review is the block.
Rewording an active rule still needs a new `Reason`, as `amended` (ADR-007).

A Break is a bug the rule's tests must catch (ADR-031). Set `test` in the config to the command
that runs the tests, such as `pytest --junitxml=.specl/junit.xml {files}`. `specl gate --run` runs
it once, then plants each Break in place, runs it again with `{files}` replaced by the rule's linked
test files, and restores every byte. A Break counts only when a linked test fails with an
assertion: an error, a crash (a `TypeError` in pytest's or Vitest's report) or a test that still
passes fails the rule. A Break whose old text no longer occurs exactly once, or that touches a test
or spec file, fails the gate as `break-stale` without running anything. Only the Breaks whose spec,
own files or linked tests changed since the drift base run; results are kept in `.specl/breaks.json`,
bound to content, and `--breaks all` runs every one, for a nightly job.

## Statuses

| Status       | Meaning                                                  | Fails the gate  |
| ------------ | -------------------------------------------------------- | --------------- |
| `passed`     | Proven by a passing test, recipe or attestation.         | never           |
| `failed`     | A linked test, a recipe step or an attestation failed.   | always          |
| `unlinked`   | No test names the criterion.                             | always          |
| `skipped`    | Every test that names it is todo or skipped.             | always          |
| `linked`     | A test names it, but no result was supplied.             | with `--strict` |
| `unverified` | A recipe has not run, or a manual check is not attested. | with `--strict` |
| `stale`      | Evidence is older than the criterion, the code or tests. | with `--strict` |
| `draft`      | Not gated yet.                                           | never           |

A result counts for the content it was recorded on. Run the tests through `specl record`:

```sh
npx specl record -- pnpm test
```

It writes `<report>.specl.json` next to each JUnit report the command wrote: the report's digest
and the digest of every file in a criterion's scope and every test that names one, as they were
when the command started. The gate then compares content. A checkout, rebase or cache restore that
keeps the bytes keeps the verdict; any change to a criterion's code or tests makes it `stale`,
whatever the file times say. Recipe results carry the same digests. A report without a record is
judged by file times, as before: stale when a file in the scope or a test that names it was
modified after the report was written. Files that git ignores, such as tool caches and build
output, never count. `checkFreshness: false` turns freshness off.

The record is a convenience, not a seal: whoever can write a report can write its record. The
verdict that counts is the one CI computes after running the tests itself.

## Languages and monorepos

specl runs on Node 22 or later and on Bun 1.2 or later (`bunx @punitarani/specl`). CI runs it on
Linux and macOS under Node and checks that Bun gives the same verdicts. Windows is untested.
The repository it checks can be in any language.

A repository with neither Node nor Bun can use the standalone executable attached to each GitHub
release (`specl-linux-x64`, `specl-linux-arm64`, `specl-darwin-x64`, `specl-darwin-arm64`). It
reads YAML and JSON specs and configs. TypeScript ones need Node or Bun; when one cannot load in
the executable, it says so.

|              | TypeScript or JavaScript                              | Python, Go and others                                                                           |
| ------------ | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Run specl    | a dev dependency, then `npx specl`                    | `npx @punitarani/specl`. Node is needed for the tool only.                                      |
| Write specs  | `*.specl.ts`, with state and event names type-checked | `*.specl.yaml` or `.json`, with machine, state and event names completed from a per-spec schema |
| Write IDs    | `CART-001`, or `cart-001` and `cart_001`              | the same: every spelling compiles to `CART-001`                                                 |
| Data models  | Import the real Zod, Valibot or ArkType schema        | Inline JSON Schema, such as the output of Pydantic's `model_json_schema()`                      |
| Link tests   | `it('CART-001: ...')`                                 | `def test_cart_001_...():` (any case), `func TestCART_001_...`, or the ID anywhere in the name  |
| Test results | JUnit XML from Vitest, Jest or Playwright             | JUnit XML from `pytest --junitxml`, `gotestsum` and others                                      |
| Scaffolds    | Vitest, Jest, Playwright                              | pytest                                                                                          |

A YAML spec with machines gets its own schema when compiled. Point its first line at it, and an
editor with the YAML language server completes and checks the machine, state and event names as
you type, as TypeScript does for `*.specl.ts`:

```yaml
# yaml-language-server: $schema=generated/schema/checkout.schema.json
```

A monorepo, mixed languages included, can be set up in two ways:

- **One project at the root.** One config whose globs reach into every package, one index, one
  gate. Scopes are paths from the root, and each package uses its own ID prefix.

  ```json
  {
    "specs": ["packages/*/specs/**/*.specl.ts", "services/*/specs/**/*.specl.yaml"],
    "junit": ["packages/*/reports/junit.xml", "services/*/reports/junit.xml"]
  }
  ```

- **One project per package, in a workspace.** Each package has its own config, generated
  directory and gate, run with `specl gate --cwd services/api`; drift then looks only at changes
  inside that package. A `specl.workspace.json` at the root lists the packages:

  ```json
  { "projects": ["packages/*", "services/*"] }
  ```

  Criterion and spec IDs are then unique across the repository: a package's own `compile` and
  `gate` read the other packages' committed indexes and fail with `workspace-duplicate-id`.
  `specl compile` at the root compiles every package and writes `specs/workspace/INDEX.md`, one
  page for agents that links to each package's index. A listed directory with no specl config or
  specs is skipped with a warning.

  At the root, `specl gate` gates every package with the same flags and base and passes only when
  all pass; `--project <dir>` (repeatable) gates only those, reports the rest as not gated, and
  still checks IDs across all of them. `specl status`, `specl context` and `specl brief` at the
  root answer from the package that holds each file. specl does not work out which packages a
  change affects: a task runner knows the dependency graph, so let it pass `--project`, or make
  the gate a per-package target (see "Task runners"). See ADR-019.

### Task runners

With Nx, Turborepo, Bazel, Pants, moon or Gradle, make the gate a target of each project that
depends on its test target, run the tests through `specl record`, and cache the report together
with its record. A cache hit then restores both, and the gate judges them by content.

```jsonc
// project.json (Nx)
"targets": {
  "test": {
    "command": "npx specl record -- pytest --junitxml=reports/junit.xml",
    "options": { "cwd": "{projectRoot}" },
    "inputs": ["default", "{projectRoot}/specs/**/*"],
    "outputs": ["{projectRoot}/reports"],
    "cache": true
  },
  "gate": {
    "command": "npx specl gate --strict",
    "options": { "cwd": "{projectRoot}" },
    "dependsOn": ["test"],
    "inputs": ["default", "{projectRoot}/specs/**/*", "{projectRoot}/reports/**/*"],
    "cache": true
  }
}
```

```jsonc
// turbo.json (Turborepo)
"tasks": {
  "test": {
    "inputs": ["$TURBO_DEFAULT$", "specs/**"],
    "outputs": ["reports/**"]
  },
  "gate": { "dependsOn": ["test"], "inputs": ["$TURBO_DEFAULT$", "specs/**", "reports/**"] }
}
```

where the package's `test` script is `specl record -- <test command>` and `gate` is
`specl gate --strict`. The test target's inputs must cover everything the criteria's scopes and
tests cover; the `default` set (Nx) and `$TURBO_DEFAULT$` (Turborepo) hold every tracked file of
the project. The gate needs history for drift: give it the base with `--base`.

Not there yet: a PyPI package, importing Pydantic models directly, running the gate for only the
packages a change touches, and a CI template for anything but npm.

## Commands

| Command                                                                 | What it does                                                                              |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `specl init [--ci] [--guard] [--owner <@team>]`                         | Set up specl in a repository. Safe to run again.                                          |
| `specl compile [--check]`                                               | Validate the specs and write `specs/generated/` (optional). `--check` writes nothing.     |
| `specl gate [--strict] [--run] [--junit <glob>] [--base <ref>]`         | Run every check and write the evidence. Exit 1 unless every criterion holds.              |
| `specl gate --allow-spec-change`                                        | Deprecated. Turns `spec-with-code` off and says so with a `waiver-used` warning.          |
| `specl gate --strict --tier <name>`                                     | Also gate criteria proven in that tier and every faster one, such as a nightly run.       |
| `specl gate --label <name>`                                             | Judge only criteria with this label (repeatable). Every other check still runs.           |
| `specl planted <patch> [--criterion <id>] [--junit <glob>] -- <cmd>`    | Check that the tests catch a known bug: baseline must pass, the patched run must fail.    |
| `specl status`                                                          | The same verdicts, without failing and without writing evidence.                          |
| `specl gate --project <dir>`                                            | At a workspace root: gate only these projects. Without it, every project.                 |
| `specl trace`                                                           | Show which test names which criterion.                                                    |
| `specl run [id]...`                                                     | Run recipes and record the results.                                                       |
| `specl record [--junit <glob>] -- <test command>`                       | Run the tests and bind each JUnit report they write to the content they ran on.           |
| `specl attest <id> --pass\|--fail --by <name>`                          | Record a manual check. Commit the file it writes.                                         |
| `specl drift [--base <ref>]`                                            | Show drift findings for the current diff.                                                 |
| `specl context [file]... [--changed]`                                   | List the criteria that govern files.                                                      |
| `specl brief [--base <ref>] [--max-bytes <n>]`                          | Everything a reviewer needs for a diff: criteria, why, verdicts, tests, documents, drift. |
| `specl scaffold [id]... [--framework vitest\|jest\|playwright\|pytest]` | Print pending tests for criteria no test names yet.                                       |
| `specl paths <spec> [machine]`                                          | List paths through a state machine, for model-based tests.                                |
| `specl import <openspec\|speckit>`                                      | Convert existing specs. Re-running keeps every ID.                                        |
| `specl skills [--dir <dir>]`                                            | Install or update the agent skills.                                                       |

Every command takes `--json`, `--cwd <dir>` and `--config <file>`. Exit codes: 0 success, 1 a
check failed, 2 wrong usage or a broken setup. Run specl from the directory that holds the config
and the specs, or point at it with `--cwd`. A project without a single spec file is an error, so a
wrong directory or a wrong glob cannot pass the gate by accident.

## For agents

`specl init` installs five skills into `.claude/skills` and `.agents/skills`:

| Skill             | When it is used                                                                                           |
| ----------------- | --------------------------------------------------------------------------------------------------------- |
| `specl-setup`     | Adding specl to a repository, or importing OpenSpec and Spec Kit specs.                                   |
| `specl-spec`      | Turning a feature, bug or requirement into criteria before code is written.                               |
| `specl-implement` | Building against a spec: find the criteria, write the tests first, pass the gate.                         |
| `specl-verify`    | Proving the work before hand-off, and answering drift findings.                                           |
| `specl-review`    | Reviewing a change: a finding that cites an unproven criterion blocks, one that cites none is a proposal. |

The package is also a Claude Code plugin (`.claude-plugin/plugin.json`), so the skills can be
installed once for every repository.

Three rules keep the verdict honest, and the skills repeat them:

- The gate rebuilds the contract from the spec sources on every run. Editing `specs/generated/` or
  `.specl/evidence.json` changes nothing.
- Only a person attests a manual check.
- A criterion is never weakened to make a check pass. The `amended` drift rule compares every
  criterion that was active at the base with the working tree, whether or not code changed. It
  fails the gate when one was removed, made `draft` or `deprecated`, reworded or rescoped, unless
  the criterion carries a `changeReason` that is new in this diff. So every exception is written in
  the spec and shows in the review. To remove a criterion, deprecate it with a reason, then delete
  it in a later change. A new title is reported as `retitled`, and evidence stays valid.
- A change to an active criterion lands on its own, where a person reviews it. The `spec-with-code`
  rule flags an active criterion that changes in the same diff as code it governs. Adding a
  criterion, or making a draft active, together with its code is the normal way to work and is not
  flagged. A criterion with a new `changeReason` is not flagged either: the written reason is the
  exception, and it is in the diff for the reviewer. A scope that matches no file is reported when
  compiling.

## Configuration

`specl.config.ts` (or `.json`). Every field is optional:

| Field             | Default                                          | Meaning                                                                                                                                                                               |
| ----------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `specs`           | `specs/**/*.specl.{ts,mts,js,mjs,json,yaml,yml}` | Spec sources.                                                                                                                                                                         |
| `tests`           | common test file patterns                        | Files scanned for criterion IDs.                                                                                                                                                      |
| `ignore`          | dependencies, virtual environments, build output | Files specl never reads.                                                                                                                                                              |
| `junit`           | `[]`                                             | JUnit XML reports the gate reads results from.                                                                                                                                        |
| `docs`            | `docs/**/*.md`                                   | Markdown whose front matter `id` a spec can link to.                                                                                                                                  |
| `outDir`          | `specs/generated`                                | Where `specl compile` writes the contract, for teams that browse it. The gate checks it only when its `index.json` exists.                                                            |
| `evidenceDir`     | `.specl`                                         | Evidence for the current commit. Do not commit it.                                                                                                                                    |
| `attestationsDir` | `specs/attestations`                             | Manual attestations. Commit them.                                                                                                                                                     |
| `allowImports`    | `zod`, `valibot`, `arktype`, `typebox`, `xstate` | Packages a spec file may import.                                                                                                                                                      |
| `checkFreshness`  | `true`                                           | Report a result as stale when the code or its tests changed after it: by content for reports and recipes with a record, otherwise by file time.                                       |
| `guardSpecs`      | `false`                                          | Make the Claude Code hook refuse edits to spec sources too.                                                                                                                           |
| `command`         | `npx specl`                                      | How this repository runs specl, such as `pnpm exec specl`, `bunx specl` or a task-runner target. Used in AGENTS.md, the skills, the hook, the CI workflow and printed advice.         |
| `tiers`           | `[]`                                             | Slower test tiers, fastest first, such as `["nightly", "release"]`. A criterion with `verify.tier` is `deferred` until `gate --tier` reaches it.                                      |
| `tierRecords`     | `["<evidenceDir>/tiers/*.json"]`                 | Globs of the records `gate --tier` writes, such as a nightly artifact downloaded before the gate.                                                                                     |
| `tierMaxAgeDays`  | `7`                                              | How old a tier's newest passing record may be, in days, or one number per tier, before its deferred criteria are `tier-overdue`.                                                      |
| `deferredProof`   | `"warn"`                                         | Severity of `tier-unproven` and `tier-overdue`: `off`, `warn` or `error`.                                                                                                             |
| `caseSets`        | `{}`                                             | Named case lists for `verify.caseSet`: a list, `{ cases, changeReason }`, or `{ file, key, changeReason }` read from JSON, YAML or text.                                              |
| `weakProof`       | `warn`                                           | Report a linked test with no assertion that can fail, a property criterion with no property test, or a model criterion whose tests name none of its events. `off`, `warn` or `error`. |
| `drift`           | `amended` `error`, every other rule `warn`       | `base`, and `scope`, `criterion`, `specWithCode`, `amended`, `retitled`, `weakened` as `off`, `warn` or `error`.                                                                      |

## What specl does not do

- It does not write specs, plans or code. Use your agent, OpenSpec, Spec Kit or a text editor.
- It does not run your tests. Your test runner does, and writes JUnit XML.
- It does not judge test quality. A criterion passes when a test that names it passes, so the
  proof is as strong as that test. Review the tests like the code.
- It is not a sandbox. TypeScript specs run in the specl process behind an import allowlist.

## Design decisions

The reasons behind the main choices are in [docs/adr](docs/adr): Zod for the contract, specl's own
small state machine format with XState optional, committed generated output, linking tests by ID,
a verdict computed from sources only, and the tooling.

## Development

```sh
pnpm install
pnpm check     # format, lint, types, schemas, tests, build, knip, publint, and specl's own gate
```

To release: set the version in `package.json` and `.claude-plugin/plugin.json`, add the entry to
`CHANGELOG.md`, and merge to `main`. Merging publishes nothing. Then publish a GitHub release with
the tag `v<version>` (for example `v0.2.0`) targeting `main`; the
[release workflow](.github/workflows/release.yml) checks that the tag matches `package.json` and is on
`main`, runs `pnpm check`, and publishes to npm with provenance. A version such as `0.2.0-beta.1`
goes to the `next` dist-tag, and its GitHub release must be marked as a pre-release. If a release
run fails, run the workflow by hand from `main` (Actions, Release, Run workflow); it publishes the
`package.json` version if npm does not have it yet.

The workflow authenticates with npm trusted publishing only (package settings on npmjs.com,
publisher GitHub Actions, repository `punitarani/specl`, workflow `release.yml`, with `npm publish`
allowed). No npm token is stored in the repository. The same release run attaches the standalone
executables, built with `bun build --compile`, to the GitHub release.

specl is specified with specl. Its criteria are in [specs/generated/INDEX.md](specs/generated/INDEX.md),
and `pnpm check` ends by running the strict gate on them. See [AGENTS.md](AGENTS.md) before
changing code.

| Path                                        | Holds                                                               |
| ------------------------------------------- | ------------------------------------------------------------------- |
| `src/model/`                                | The contract: Zod schemas and types for specs, config and evidence. |
| `src/compile/`                              | Loading, validating and rendering specs.                            |
| `src/trace/`, `src/evidence/`, `src/drift/` | Linking tests, judging criteria, drift rules.                       |
| `src/gate.ts`                               | The gate: the one place that puts the checks together.              |
| `src/adapters/`                             | AGENTS.md, skills, the Claude Code hook, XState, importers.         |
| `src/cli/`                                  | One file per command.                                               |
| `skills/`, `templates/`, `schema/`          | Shipped with the package. `schema/` is generated by `pnpm schema`.  |
| `specs/`, `test/`                           | specl's own specs and the tests that prove them.                    |

## License

MIT
