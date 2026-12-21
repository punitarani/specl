---
id: ADR-013
title: A workspace file ties several specl projects into one gate
status: superseded
date: 2026-12-19
---

# ADR-013: Workspaces

## Context

Review finding C2. In a monorepo with one specl project per package, the same criterion ID can be
declared in two packages, there is no root index, and nothing gates the whole repository. With one
project at the root instead, a test run of one package, or a report a task runner skipped because
the package was unaffected, leaves the other packages' criteria `linked`, which fails `--strict`.

## Proposal

- `specl.workspace.json` at the root lists project directories (globs allowed). Each project keeps
  its own config, specs, generated output and evidence.
- `specl compile` at the root also checks that criterion IDs and spec IDs are unique across
  projects, and writes a root `INDEX.md` and `index.json` that link to each project's index.
- `specl gate --workspace` runs each project's gate and passes only when all pass. Drift and the
  `amended` rule (ADR-007) run per project against the same base.
- `specl context` and `specl brief` at the root route each file to the project that contains it.

## Wiring with affected-only task runners (document now, no code needed)

- Make the gate target depend on the test target, per project.
- Declare the JUnit file as a cached output of the test target, so a cache hit restores it.
- Set `checkFreshness: false` where the task runner's input hash already decides freshness. File
  times are wrong after a cache restore (see ADR-015).
- A package spec can already link root documents with `docs: ["../../docs/**/*.md"]`.

## Why not now

It is the largest change in the review and touches compile, gate, drift, context and init. The
wiring above already makes per-package gates work; the workspace adds the cross-package uniqueness
check and one command. It should follow the brief (ADR-012), which it extends.

## Superseded

Built as ADR-019, which keeps this shape and adds the per-project duplicate check, the root
`--project` filter, and the reason specl does not compute affected projects itself.
