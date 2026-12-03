---
id: ADR-005
title: The gate recomputes the verdict from sources and treats spec files as declarations
status: accepted
date: 2026-12-02
---

# ADR-005: The verdict comes from the sources

## Context

The agent that writes the code also has write access to every file in the repository. The verdict
must not depend on anything it can edit to its advantage.

## Decision

- `specl gate` compiles the contract from the spec sources on every run. It never reads
  `specs/generated/` or an earlier `.specl/evidence.json` as input. It only checks that the
  generated directory matches.
- Manual checks are recorded by `specl attest`, in files that are committed and name a person.
  They go stale when the criterion or the code in its scope changes.
- CI runs `specl gate --strict --run`, which also re-runs every recipe instead of trusting
  recorded recipe results.
- Spec files are declarations. Before a TypeScript spec is loaded, its imports are checked against
  an allowlist: specl, relative files, and the packages in `allowImports`.
- The optional Claude Code hook refuses edits to generated files and attestations. It prevents
  honest mistakes and is not a security boundary.

## Consequences

- A forged evidence file or an edited generated file changes nothing, and the second is reported.
- An agent can still weaken a spec source or a test. The drift check reports an active criterion
  that is reworded, removed or made inactive together with its code, and code review covers the
  rest; `guardSpecs` and the hook make it harder.
- TypeScript specs run in the specl process. There is no operating system sandbox in v0, so a
  relative import can still run code. The allowlist blocks the common cases, not a determined
  attacker.
