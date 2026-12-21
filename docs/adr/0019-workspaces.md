---
id: ADR-019
title: A workspace file ties projects into one index and one gate
status: proposed
date: 2026-12-21
---

# ADR-019: Workspaces

Accepts the shape proposed in ADR-013, with the changes below. Serves R1 and R2 (journey J2).

## Decision

- `specl.workspace.json` at the repository root lists project directories, globs allowed:
  `{ "projects": ["packages/*", "services/api"] }`. A listed directory without a specl config or
  spec files is skipped with a warning, so a glob may match more than specl projects.
- Each project keeps its own config, specs, generated output, evidence and drift base. Nothing
  about a single-project repository changes.
- Criterion IDs and spec IDs are unique across the workspace. A project's own `compile` and `gate`
  find the workspace that lists them, read every other project's committed `index.json`, and report
  a duplicate as `workspace-duplicate-id`, an error. So a per-project gate under a task runner
  catches it without compiling anything else.
- At the root, with the workspace file present, `specl compile` compiles every project and writes
  `specs/workspace/INDEX.md` and `index.json` (setting `outDir` in the workspace file), each row
  linking to the owning project's index.
- `specl gate` at the root runs each project's gate with the same flags and base, and passes only
  when every gated project passes and the workspace checks pass. `--project <dir>` (repeatable)
  gates only those projects; the uniqueness check still covers every project.
- `specl context` and `specl brief` at the root route each file to the deepest project that holds
  it, and print the files no project holds.

## Affected-only task runners

specl does not decide which projects a change affects: the task runner knows the dependency graph
and specl does not. The recommended wiring is a `gate` target per project that depends on that
project's `test` target, cached by the runner, so an unaffected project's gate is a cache hit. The
root `specl gate` is for a full run, or takes the affected list from the runner through
`--project`. A project left out of `--project` is reported as not gated, never as passed.

## Why not a `--changed` heuristic

Projects with changed files since the base miss a project whose dependency changed. A heuristic
that is wrong in the dangerous direction is worse than asking the runner.
