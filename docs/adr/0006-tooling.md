---
id: ADR-006
title: Tooling for a small, readable codebase
status: accepted
date: 2026-12-02
---

# ADR-006: Tooling

## Decision

| Need      | Tool                  | Note                                                                                                                                                     |
| --------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint      | oxlint                | Correctness, suspicious and perf rules are errors. Limits keep code readable: 60 lines per function, 300 per file, complexity 12, depth 3, 4 parameters. |
| Format    | oxfmt                 | 100 columns, single quotes.                                                                                                                              |
| Types     | TypeScript 7, strict  | `erasableSyntaxOnly`, so Node runs the sources directly.                                                                                                 |
| Build     | tsdown                | ESM and type declarations for the library and the CLI.                                                                                                   |
| Tests     | Vitest and fast-check | JUnit output feeds specl's own gate.                                                                                                                     |
| Dead code | knip                  | Unused files, exports and dependencies fail the check.                                                                                                   |
| Package   | publint               | Checks the published shape.                                                                                                                              |

`pnpm check` runs all of them and then `specl gate --strict --run` on specl's own specs.

## Two rules are off on purpose

- `unicorn/no-thenable`: criteria have a `then` field (Given/When/Then).
- `oxc/no-map-spread`: the code prefers new objects over mutation.
