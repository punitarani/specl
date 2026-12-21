# User journeys and prior art for 0.3.0

This note is the analysis behind ADR-018 to ADR-026. It walks the journeys specl must serve, from
install to the hundredth pull request, names where each one fails on 0.2.0, and lists the prior art
each decision took from or rejected. Every failure marked "reproduced" has a test that runs the
real CLI in a temporary project on 0.2.0.

## Journeys

### J1. A solo developer adds specl to an existing single-package repository

| Step                   | Commands                                        | Needs to know                  | Fails today                                                             | Requirement |
| ---------------------- | ----------------------------------------------- | ------------------------------ | ----------------------------------------------------------------------- | ----------- |
| Install and init       | `npm i -D @punitarani/specl`, `specl init --ci` | Which test runner writes JUnit | Nothing                                                                 | —           |
| First spec, first test | `specl compile`, `specl scaffold`               | ID in the test name            | Nothing                                                                 | —           |
| First green gate       | `vitest run`, `specl gate --strict`             | That the report must be fresh  | Running one test file turns every other criterion `linked` (reproduced) | R3          |
| Day 2: branch switch   | `git switch`, `specl gate --strict`             | Nothing should change          | Every criterion `stale` though no byte changed (reproduced)             | R3          |
| A slow check           | `verify.tier: nightly`                          | Where nightly results go       | Nothing ever says nightly has not run (reproduced)                      | R6          |

### J2. A team adopts specl from the first commit of a polyglot monorepo

The repository has TypeScript packages and Python services, Nx or Turborepo running only affected
projects, a merge queue, and a ten-minute CI budget.

| Step                                  | Commands                                   | Needs to know                                            | Fails today                                                                                                 | Requirement |
| ------------------------------------- | ------------------------------------------ | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ----------- |
| One spec project per package          | `specl init` in each                       | That IDs are global                                      | `IDS-001` in a Python and a TS package: both gates green (reproduced)                                       | R1          |
| Wire the gate into the task runner    | `nx run api:gate`                          | Inputs and outputs to declare                            | No recipe exists; a cache restore gives an old report a new time, so a real code change passes (reproduced) | R2, R3      |
| Turn freshness off as the README says | `checkFreshness: false`                    | That the runner's hash must cover specs, scope and tests | With it off, a hand-run gate judges new code against an old report and passes (reproduced)                  | R3          |
| Root view for agents and reviewers    | `specl context`, `specl brief` at the root | Which project owns a file                                | Root has no specs: exit 2 (reproduced)                                                                      | R1          |
| Same version list in twenty criteria  | `verify.cases`                             | —                                                        | Twenty copies drift from each other and from the CI matrix                                                  | R5          |
| Milestone "release 1.2 done"          | —                                          | —                                                        | No labels, no subset gate                                                                                   | R7          |
| CI image without Node, or Bun only    | —                                          | Whether Bun is supported                                 | Bun works but is untested; no path without a JS runtime                                                     | R8          |

### J3. A coding agent implements a feature against criteria

The agent reads `INDEX.md`, runs `specl context`, writes tests first, and runs the gate. The easy
paths to green, and where each stands after 0.3.0:

| Shortcut                                                  | 0.2.0                                              | 0.3.0                                                                                   |
| --------------------------------------------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Reword or delete the failing criterion                    | `amended` error unless a new `changeReason`        | Same                                                                                    |
| Move it to a slower tier                                  | `amended` (tier is in the fingerprint)             | Same, and the tier's age is reported                                                    |
| Drop the failing case from a shared list                  | Only inline lists exist; dropping one is `amended` | A case removed from a case set is `amended` unless the set has a new `changeReason`     |
| Remove the milestone label from the failing criterion     | —                                                  | `amended`                                                                               |
| Gate only the label or the project that passes            | —                                                  | The subset never hides compile, drift or workspace errors; an unknown label is an error |
| `touch` the old report after changing code                | Passes (mtime)                                     | The report's digest record no longer matches the code: `stale`                          |
| Hand-write a JUnit file                                   | Passes locally                                     | Still passes locally; CI's run is the verdict (ADR-018 re-argues ADR-015)               |
| Planted-bug patch that edits the test instead of the code | —                                                  | `specl planted` refuses a patch that touches test or spec files                         |
| Planted-bug command that always fails (`false`)           | —                                                  | The unpatched baseline must pass first                                                  |
| Turn off a rule with `--allow-spec-change`                | Silent                                             | A `waiver-used` warning in the evidence and the report                                  |

### J4. A reviewing agent and a human reviewer judge a diff

`specl brief --base main` gives the criteria a diff touches. The reviewer needs to see a weakening
(it does: `amended`), the reason (it does: `changeReason`), whether the proof is fresh for this
content (0.2.0 trusts file times), and in a monorepo which project's criteria apply (0.2.0 cannot
say). A waiver must show in the evidence (0.2.0 leaves no trace, reproduced). Adequacy records
(ADR-014) would record the reviewer's judgment of a test; its re-evaluation says why they wait.

### J5. A platform owner proves a contract across adapters, releases and platforms

Twenty criteria each hold `cases: [sqlite, postgres, mysql]`, and the CI matrix lists the same
three. A fourth adapter is added to the matrix; nothing fails, because no criterion's list changed
(R5). Paid end-to-end proofs run nightly in tier `nightly`; a broken nightly job stops reporting and
the pull request gate keeps saying `deferred` for weeks (R6). Planted bugs for the riskiest
criteria have no runner (R4).

### J6. A maintainer migrates from OpenSpec, Spec Kit, or an earlier specl

`specl import openspec` keeps IDs. Upgrading from 0.1.0 or 0.2.0 must keep every spec and config
valid with the same verdicts (a constraint for every change here). New in the journey: a team that
moves from one root project to a workspace must not lose its drift base, because the root index
changes location (ADR-019 keeps each project's index where it was).

## What the journeys changed in the requirements

- Kept as written: R1, R5, R6, R7, R8.
- Reshaped R2: specl ships the recipe (inputs, outputs, dependsOn) and a content-bound report, but
  does not decide "affected". The task runner already knows the dependency graph, which specl does
  not. The workspace gate takes the projects to gate from the runner (`--project`), and every
  project's uniqueness is always checked.
- Reshaped R3: the digest is recorded next to the report by `specl record -- <test command>`.
- Reshaped R4: a command, `specl planted`, that a recipe calls; no new verify kind (ADR-017 stands).
- Kept R9 in a narrow form: compile writes a schema per spec with its machine, state and event
  names as enums (ADR-025). No language package.
- Added from J3: a removed label and a removed case-set entry are amendments; an unknown `--label`
  is an error; a waiver is visible.
- Deferred: adequacy records (ADR-014) and the hygiene checks of ADR-016. Both ADRs carry a
  re-evaluation; none of the journeys fails for want of them before the guards above exist.

## Prior art

| Prior                                                                          | Taken                                                                                                   | Rejected, and why                                                                                                                |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Bazel action cache and test result caching                                     | Results keyed by a digest of inputs, not file times                                                     | A full action graph and hermetic sandbox: specl does not run tests                                                               |
| Nx `inputs`, `outputs`, `dependsOn`, `namedInputs`                             | The recipe: gate depends on test, the report is a cached output, inputs name specs, scope and tests     | Reimplementing affected detection in specl                                                                                       |
| Turborepo `inputs`, `outputs`, `$TURBO_DEFAULT$`                               | Same recipe for `turbo.json`                                                                            | Same                                                                                                                             |
| Pants, moon, Gradle build cache                                                | Same shape; documented as "declare the same inputs and outputs"                                         | —                                                                                                                                |
| in-toto links and SLSA provenance                                              | Materials and products recorded as digests next to the artifact                                         | Signing: any key in the repository is a key the agent can use, so a signature adds no proof locally (ADR-018)                    |
| Stryker dry run, cargo-mutants baseline                                        | Run the unmutated baseline first; refuse to judge if it fails                                           | Generating mutants: specl keeps one hand-written bug per criterion                                                               |
| mutmut                                                                         | Mutate in place and restore                                                                             | Its cache of results                                                                                                             |
| cargo-mutants scratch copy, PIT                                                | A scratch copy is the cleanest isolation                                                                | Copying the tree and its dependencies is slow and language-specific; in-place with byte restore works for any language (ADR-023) |
| pytest `parametrize` ids, Vitest and Jest `each`, Go subtests, Rust test names | A case is a separate word in the test name (ADR-009, unchanged)                                         | —                                                                                                                                |
| GitHub Actions `strategy.matrix`, Pact consumer version selectors              | A case set read from the file that already holds the list, by key                                       | Evaluating matrix `include`/`exclude` expressions: specl reads a plain list only                                                 |
| EARS, Gherkin, OpenSpec, Spec Kit, Kiro                                        | Unchanged forms                                                                                         | —                                                                                                                                |
| DO-178C and ISO 26262 traceability matrices                                    | Every requirement traces to a test and a result; a subset (baseline) view never changes the full matrix | Formal baselines and sign-off records                                                                                            |
| JUnit XML from Vitest, Jest, pytest, gotestsum, Bun, Surefire                  | `bun test --reporter=junit` is read as is, nested suites included                                       | —                                                                                                                                |
| Test impact analysis and flaky-test trackers                                   | They key results by test identity and input digest, like ADR-018                                        | Retrying flaky tests: a retry hides a failure from the gate                                                                      |
