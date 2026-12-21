# Changelog

## 0.4.0

Spec-first planning. Every 0.3.0 spec and config still compiles with the same verdicts; all new
fields are optional. ADR-027 to ADR-037 record the decisions and stay `proposed` until accepted.

- **Markdown specs are plans.** A `*.specl.md` file holds front matter (`spec`, `code`, `owners`,
  `labels`, `links`, `intent`), Decisions, Rules, a Build order and Open questions. Each rule is a
  `### <slug>: Title` heading with its statement and `Proof:`, `Break:`, `Risk:`, `Tier:`,
  `Labels:`, `Rests on:` and `Reason:` lines, and an optional example table. A mistyped field or
  section is a compile error, never a lost line; fenced code is statement text. Rule IDs are
  `<spec>#<slug>`; a slug written like a 0.x ID (`cart-001`) keeps that ID. See ADR-027, ADR-028,
  ADR-033.
- **Proof links.** `Proof: <file> > <test name>` links a rule to a test without its ID in the test
  name, for pytest, Vitest, Jest, Bun, Go, Surefire and others; a command in backticks is a recipe;
  `planned (step <n>)` marks work not built yet. A Proof that matches no test leaves the rule
  unproven and names the closest test. Rules show as planned, unproven or proven. See ADR-029,
  ADR-030.
- **`specl ready`** checks a plan before any code: every rule has a Proof, every `Risk: high` rule
  has a Break, nothing rests on an undecided decision, no blocking question is open, and the Build
  order names every rule. See ADR-032.
- **Breaks in the PR gate.** A Break is a bug the rule's tests must catch. With `test` set in the
  config, `specl gate --run` runs the tests once, then plants each Break whose spec, files or tests
  changed, runs the linked tests, and restores every byte. A Break counts only when a linked test
  fails on an assertion; a crash, a hang (stopped after ten minutes) or a passing test fails the
  rule. A Break whose text is gone is `break-stale`. Results are bound to content in
  `.specl/breaks.json`; `--breaks all` runs every one. A test command that exits non-zero fails the
  gate (`tests-failed`). See ADR-031.
- **No generated files by default.** Drift compiles the base commit in memory, so `specs/generated/`
  is optional and two branches that add rules conflict only in the spec. `init` writes a Markdown
  starter and a `test` comment in the config. See ADR-034.
- **Weakening goes to a person.** Removing a rule, Proof, Break or example row, lowering Risk, or
  making a rule planned again is `weakened` drift (default `warn`), shown with its `Reason:`.
  `specl brief` shows changed rules before and after. `specl init --owner @team` makes the team a
  code owner of the specs. A Markdown plan may widen its `code` list without `amended` drift. See
  ADR-035.
- **Context for agents.** `specl context` groups rules by spec, puts rules with a Break on the file
  first, and lists open questions once; `--all` lists every rule. See ADR-036.
- **`specl import specl`** converts TypeScript, YAML and JSON specs to Markdown with the same IDs
  and verdicts, and keeps a spec it cannot convert whole, with the reason.
- **One skill.** `specl-spec`, `specl-implement` and `specl-verify` are now one `specl` skill (plan,
  build, prove) with a reference beside it; `specl-setup` and `specl-review` stay.
- **Fixes.** CLI output is written with `process.stdout`, since Bun 1.2 cut `console.log` output to a
  pipe at 64 KiB. JUnit crash detection knows RSpec, PHPUnit, xUnit, Playwright, node:test and
  nextest assertion types.

## 0.3.0

- **Bun is supported.** specl runs on Bun 1.2 or later as well as Node 22; `engines` says so. A CI
  job judges specl's own specs under both on the same report and fails if any verdict differs
  (RUNTIME-001). Each GitHub release gets standalone executables for Linux and macOS, x64 and
  arm64, for repositories with neither runtime. They read YAML and JSON specs and configs
  (RUNTIME-002); a TypeScript one that cannot load there is refused with a message that names
  Node or Bun. The README shows
  the three steps that matter on a CI system other than GitHub Actions. See ADR-024.
- **A written reason excuses `spec-with-code` too.** A criterion that changes together with its
  code is no longer flagged when it carries a `changeReason` that is new in the diff, so a small
  change to a criterion and its code can be one pull request. `--allow-spec-change` still works in
  0.x but is deprecated: every run that uses it adds a `waiver-used` warning to the evidence and
  the report. It will be removed in 1.0. `specWithCode` stays `warn`. See ADR-026.
- **ADR-007 to ADR-012 are ready for acceptance.** Each has a section with what shipped, the
  criteria that prove it, and open points. They stay `proposed` until the maintainer accepts them.
- **A schema per spec.** `specl compile` writes `<outDir>/schema/<spec-id>.schema.json` for each
  spec with machines: the source schema with model criteria limited to the spec's machine, state
  and event names, and each machine's `initial` and `on` targets limited to its own states. Point a
  YAML spec at it with `# yaml-language-server: $schema=generated/schema/<spec-id>.schema.json` and
  any editor with the YAML language server completes and checks the names, in any language's
  repository. See ADR-025.
- **Planted bugs.** `specl planted <patch> [--criterion <id>] -- <test command>` checks that the
  tests catch a known bug. It refuses a patch in tests or specs, or outside the criterion's scope;
  requires the command to pass without the patch; applies it in place and restores every touched
  file byte for byte, also on interrupt; and prints `planted bug caught` and exits 0 only when the
  patched run fails. Run it from a recipe in a slower tier. See ADR-023.
- **Tier records.** `specl gate --tier <name>` writes `<evidenceDir>/tiers/<name>.json` with each
  criterion it judged, its status and fingerprint. Every gate reads the records (config
  `tierRecords`) and reports a deferred criterion as `tier-unproven` when no record of its tier, or
  a slower one, shows it passing as worded now, and as `tier-overdue` when that record is older
  than `tierMaxAgeDays` (default 7). Severity `deferredProof`, default `warn`. The status stays
  `deferred`, so a record can never pass a pull request. See ADR-021.
- **Labels.** `labels` on a spec or a criterion group criteria; a criterion carries its own and its
  spec's, in the index and the generated views. `specl gate --label <name>` (repeatable, also on
  `status` and at a workspace root) judges only the labeled criteria and names the labels in the
  evidence, while compile errors, stale generated files and drift errors still fail it. A label no
  criterion carries is a usage error. Removing a label from an active criterion is `amended`.
  See ADR-022.
- **Case sets.** Config `caseSets` declares a case list once, inline or read by key from a file
  the repository already keeps (a CI matrix, a supported-versions file); `verify.caseSet` names
  it. Every case of the set needs its own result, and a case added there is required everywhere
  the set is named. Removing a case is an `amended` finding naming every criterion that used it,
  excused by a new `changeReason` on the set. See ADR-020.
- **Workspaces.** `specl.workspace.json` lists the projects of a monorepo, globs allowed. Criterion
  and spec IDs are unique across them: a project's own `compile` and `gate` read the others'
  committed indexes and fail with `workspace-duplicate-id`. `specl compile` at the root compiles
  every project and writes `specs/workspace/INDEX.md` and `index.json`. `specl gate` and
  `specl status` at the root gate every project (or those named with `--project`) and pass only
  when all pass; `specl context` and `specl brief` at the root answer from the project that holds
  each file. See ADR-019.
- **Results bound to content.** `specl record -- <test command>` runs the tests and writes
  `<report>.specl.json` next to each JUnit report: the report's digest and the digest of every
  file the criteria depend on when the command started. The gate judges such a report by content,
  so a checkout, rebase or cache restore no longer flips a verdict either way, and a code change
  under a restored report is `stale`. A file that changed during the run is left out. Recipe
  results carry the same digests. Reports without a record are judged by file times, as before.
  The README shows the Nx and Turborepo wiring. See ADR-018.
- **Contract for 0.3.0.** New optional fields, all valid alongside every 0.2.0 spec and config:
  `labels` on a criterion and on a spec, `verify.caseSet`; config keys `caseSets`, `tierRecords`,
  `tierMaxAgeDays` and `deferredProof`; `inputs` on a recipe result; `labels` on the evidence; and
  `specl.workspace.json` with its published schema. The decisions are ADR-018 to ADR-026. Each
  field takes effect in the change that implements it.
- **Declare IDs in lowercase or with underscores.** A spec may write `cart-001`, `cart_001` or
  `CART_001`; all are the criterion `CART-001`, which is what the compiled contract, evidence and
  attestation files hold. `specl attest cart_001` and `specl run cart_001` work too. Spec IDs and
  tier names may be snake_case, such as `user_auth`. See ADR-008.

## 0.2.0

- **Amending an active criterion needs a reason in the spec.** The new `amended` drift rule fails
  the gate when a criterion active at the base is removed, made inactive, reworded or rescoped
  without a new `changeReason`, whether or not code changed. `--allow-spec-change` does not waive
  it. A new title is reported as `retitled` and keeps evidence fresh. A scope that matches no file
  is a `scope-unmatched` warning. See ADR-007.
- **Lowercase IDs link.** `def test_cart_001_adds():` links to `CART-001` in test files and in
  JUnit names, so Python repositories need no pep8-naming exception. Only known IDs match in
  lowercase, so ordinary identifiers are never reported. The pytest scaffold emits lowercase names.
  See ADR-008.
- **One drift finding per changed file.** A `scope` finding now names one file and every criterion
  that governs it (`criteria` in JSON when there are several), so one edit gives one warning.
- **`specl context` fixes.** A statement keeps the casing its author wrote, so `decide()` is no
  longer printed as `Decide()`. Documentation, specs and generated files are no longer listed as
  "not governed by any criterion". Generated views of a `shall` that starts in lowercase change
  once: run `specl compile` after upgrading.
- **`command` setting.** Repositories that run specl through `pnpm exec`, `bunx` or a task runner
  set `command`, and init writes it into AGENTS.md, the installed skills, the Claude Code hook and
  the CI workflow. Printed advice such as "Run: ... compile" uses it too. Default: `npx specl`; the JSON config
  init writes for a repository without Node tooling sets `npx @punitarani/specl`, because `npx specl`
  only works where the package is installed.
- **Tiers.** Config `tiers` lists slower tiers, fastest first, and `verify.tier` puts a criterion
  in one. Without `--tier`, or below its tier, it is `deferred`, which never fails the gate.
  `specl gate --tier nightly` judges it. A tier the config does not list is a `tier-unknown` error,
  and recipes in a deferred tier are not run. See ADR-010.
- **Required cases.** `verify.cases` lists variants, such as drivers or platforms, that each need
  their own passing result. A result covers a case when its name holds the ID and the case as a
  separate word, for any runner. The result lists each case as passed, failed, skipped or missing.
  See ADR-009.
- **Weak-proof warnings.** A linked test with no assertion that can fail (`assert True` counts as
  none), a `property` criterion with no property-based test, and a `model` criterion whose tests
  name none of its events get a `weak-proof` problem. Markers come from a table per language
  (Python, JavaScript and TypeScript, Go, Rust, Java and Kotlin); any other language gets no claim.
  Config `weakProof`, default `warn`. See ADR-011.
- **`specl brief` and the `specl-review` skill.** `specl brief --base <ref>` prints, for each
  criterion that governs a changed file, its statement, rationale, verdict, linked tests with file
  and line, and linked documents with their status, then the gate's problems, drift findings and
  changed code no criterion governs. Markdown is capped by `--max-bytes` and names what it left out; `--json` has
  everything. The fifth skill, `specl-review`, holds one convention: a finding that cites an
  unproven criterion blocks, a finding that cites none is a proposal. See ADR-012.
- **Why, what is left out, and decision status.** A criterion's `rationale` and a spec's
  `outOfScope` appear in the generated view. A linked document whose front matter `status` is not
  `accepted` (or `approved`, `final`) shows it beside the link, and an active criterion that rests
  only on such documents gets a `decision-not-accepted` warning. See ADR-012.
- **Contract for the 0.1.0 review fixes.** New optional fields, all valid alongside every 0.1.0
  spec and config: `changeReason` and `rationale` on a criterion, `outOfScope` on a spec,
  `cases` and `tier` on `verify`; config keys `command`, `tiers`, `weakProof`, `drift.amended`
  and `drift.retitled`; the `deferred` status; the `amended` and `retitled` drift rules. The
  decisions are in ADR-007 to ADR-012. Each field takes effect in the change that implements it.
- **Published as `@punitarani/specl`.** The command is still `specl`, and spec files may import
  from either name. New versions are published from a GitHub release through npm trusted
  publishing; merging to main publishes nothing.
- **Review fixes.** `specl trace` no longer reports a tiered criterion as unlinked; a case named
  like part of the criterion ID is no longer covered by it; a criterion with cases and only
  skipped tests is `skipped`; a lowercase name with two IDs links both; weak-proof markers know
  Kotlin, Playwright `test.describe`, Rust proptest, Gomega and IDs in comments, docstrings or
  annotations; `specl brief` stays under `--max-bytes`, shows spec-level documents and gate
  problems, and no longer lists test files or `requirements.txt` wrongly; `specl import` keeps
  `rationale`, `changeReason` and `outOfScope`.

## 0.1.0

The first release.

- **Spec contract.** Specs are typed data in `*.specl.ts`, `*.specl.yaml` or `*.specl.json`:
  criteria with stable IDs, data models, flat state machines and links to PRDs and ADRs. All three
  compile to the same JSON, described by a published JSON Schema.
- **Compiler.** `specl compile` validates every spec and writes the JSON contract, a readable
  Markdown view with generated Mermaid diagrams, and an index. `--check` fails when it is stale.
- **Gate.** `specl gate` links tests to criteria by the ID in the test name, reads results from
  JUnit XML, runs recipes, reads attestations, checks drift, and writes `.specl/evidence.json` and
  `.specl/report.md`. `--strict` accepts only proof.
- **Honest verdicts.** The contract is rebuilt from the sources on every run. A result that is
  older than the code in a criterion's scope, or than the tests that name it, is `stale`. A project
  without a spec file is an error.
- **Recipes.** Criteria checked by shell steps, with a timeout that stops the step and everything
  it started, and expectations on the exit code and on the whole output.
- **Attestations.** `specl attest` records a manual check by name. It goes stale when the criterion
  or the code in its scope changes.
- **Drift.** Three rules, each off, a warning or an error: code that changed without its tests, a
  criterion that changed without its tests, and an active criterion that changed together with
  its code.
- **For agents.** `specl init` writes the config, a starter spec, an `AGENTS.md` block, four
  skills and a CI workflow. `specl context`, `specl scaffold` and `specl paths` answer what governs
  a file, what tests are missing and which paths a model test must drive. Importers for OpenSpec
  and Spec Kit keep every ID. The package is also a Claude Code plugin.
- **Languages.** specl runs on Node 22 or later. The repository it checks can be in any language
  whose test runner writes JUnit XML. Scaffolds exist for Vitest, Jest, Playwright and pytest.
