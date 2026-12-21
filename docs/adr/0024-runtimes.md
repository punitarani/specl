---
id: ADR-024
title: specl supports Node and Bun, and ships a binary for repositories with neither
status: proposed
date: 2026-12-21
---

# ADR-024: Runtimes, installation and CI templates

Serves R8 (journeys J1, J2).

## Decision

- Supported: Node 22 or later, and Bun 1.2 or later. CI runs the built CLI under Bun against
  specl's own specs (`bun dist/cli.mjs gate --strict --run`), on the same report Node judged, and
  fails if any verdict differs. `engines` gains `bun`.
- For a repository with neither: a standalone executable built with `bun build --compile` for
  Linux and macOS (x64 and arm64), attached to each GitHub release by the release workflow. It reads
  YAML and JSON specs and configs. TypeScript specs need Node or Bun, because they import the
  repository's own Zod or Valibot schemas.
- No container image: it adds a registry and a second release artifact to keep in step, and the
  binary covers a CI image without Node.
- One CI template, for GitHub Actions, as now. It runs `command`, so a repository whose gate is a
  task-runner target (`nx run-many -t gate`) keeps one CI path. For other CI systems the README
  shows the three lines that matter (fetch history, run tests through `specl record`, run the gate).
  More templates would be a second CI definition to keep in line with the task runner.
