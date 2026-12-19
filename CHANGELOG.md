# Changelog

## Unreleased

- **Amending an active criterion needs a reason in the spec.** The new `amended` drift rule fails
  the gate when a criterion active at the base is removed, made inactive, reworded or rescoped
  without a new `changeReason`, whether or not code changed. `--allow-spec-change` does not waive
  it. A new title is reported as `retitled` and keeps evidence fresh. A scope that matches no file
  is a `scope-unmatched` warning. See ADR-007.

- **Lowercase IDs link.** `def test_cart_001_adds():` links to `CART-001` in test files and in
  JUnit names, so Python repositories need no pep8-naming exception. Only known IDs match in
  lowercase, so ordinary identifiers are never reported. The pytest scaffold emits lowercase names.
  See ADR-008.

- **Contract for the 0.1.0 review fixes.** New optional fields, all valid alongside every 0.1.0
  spec and config: `changeReason` and `rationale` on a criterion, `outOfScope` on a spec,
  `cases` and `tier` on `verify`; config keys `command`, `tiers`, `weakProof`, `drift.amended`
  and `drift.retitled`; the `deferred` status; the `amended` and `retitled` drift rules. The
  decisions are in ADR-007 to ADR-012. Each field takes effect in the change that implements it.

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
