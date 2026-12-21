---
spec: workspace
code: [src/workspace/**, src/model/workspace.ts]
links: { 'adr': ['ADR-019'] }
intent: ./workspace.md
---

# Workspaces

Several specl projects in one repository, with one index, one gate and unique IDs.

## Rules

### work-001: A criterion or spec ID declared in two projects is an error

Given a specl.workspace.json that lists two projects, when both declare the same criterion ID or spec ID, and either project compiles or gates on its own, then it fails with "workspace-duplicate-id", naming the other project.
Reason: converted from specs/workspace.specl.ts by specl import, wording unchanged.

### work-002: Compiling at the root compiles every project and writes a root index

When specl compile runs in the directory that holds specl.workspace.json, then each listed project is compiled into its own generated directory, and the workspace index lists every criterion with the project that owns it, and a listed directory without a specl config or specs is skipped with a warning.
Reason: converted from specs/workspace.specl.ts by specl import, wording unchanged.

### work-003: The root gate passes only when every gated project passes

When specl gate runs at the workspace root, then each project is gated with the same flags and base, and the gate fails if any project fails, and with --project only those projects are gated, the others are reported as not gated, and IDs are still checked across all of them.
Reason: converted from specs/workspace.specl.ts by specl import, wording unchanged.

### work-004: Context and brief at the root route files to their project

When specl context or specl brief runs at the workspace root, then each file is looked up in the deepest project that holds it, and files that no project holds are listed as such.
Reason: converted from specs/workspace.specl.ts by specl import, wording unchanged.
