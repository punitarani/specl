---
id: ADR-037
title: The path to 1.0
status: proposed
date: 2026-12-21
---

# ADR-037: The path to 1.0

Serves S10, G8 (journey J12). In 0.4.0 a deprecation is a warning only; nothing is removed.

## Decision

| Concept (0.x)                                                                         | 1.0                                                                                                             | Evidence                                           |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Markdown specs                                                                        | keep: the one authoring format                                                                                  | J7: the plan needs sections the other formats lack |
| TypeScript, YAML, JSON specs                                                          | deprecate, then remove; `specl import specl` converts                                                           | J12: conversion keeps IDs and verdicts             |
| IDs in test names                                                                     | deprecate; Proof links replace them                                                                             | J8: G7, 204 renames in the trial                   |
| given/when/then, EARS fields                                                          | fold into one statement sentence (EARS words allowed)                                                           | One wording per rule (G4)                          |
| `model` proof, `machines`, `paths`                                                    | remove: a model-based test is a test                                                                            | No journey needs them                              |
| `manual` proof, `attest`                                                              | fold into a decision's confirmation                                                                             | MADR; J9                                           |
| `property` proof                                                                      | fold into `test`                                                                                                | Same verdict code path                             |
| `recipe` proof                                                                        | keep as a command Proof                                                                                         | Builds, CLIs and services                          |
| weak-proof warnings                                                                   | remove: Breaks replace them                                                                                     | J8: swap and point-at dodges pass with them        |
| drift `scope`, `criterion`                                                            | remove: re-proving a changed rule replaces them                                                                 | J10: 17 warnings for one refactor                  |
| drift `amended`, `retitled`, `specWithCode`                                           | fold into `weakened` and `brief` (ADR-035)                                                                      | J9                                                 |
| nine statuses                                                                         | fold into planned, unproven, proven (ADR-030)                                                                   | G8                                                 |
| per-spec schemas                                                                      | remove with YAML specs                                                                                          | Only YAML editors use them                         |
| generated directory, `compile`                                                        | opt-in view; rendered on demand                                                                                 | ADR-034                                            |
| `scaffold`                                                                            | remove: Proof names existing tests                                                                              | G7                                                 |
| `trace`, `status`, `drift`                                                            | fold into `gate` and `context`                                                                                  | One way to do each thing                           |
| `run`, `record`, `planted`                                                            | fold into `gate --run` and Breaks                                                                               | ADR-031                                            |
| `import openspec`, `import speckit`                                                   | keep                                                                                                            | J6                                                 |
| workspaces, content-bound results, labels, tiers, tier records, standalone executable | keep                                                                                                            | 0.3.0 journeys J1, J2, J5                          |
| case sets                                                                             | keep for platform matrices; tables do not replace them                                                          | J5                                                 |
| `context`, `brief`, `ready`, `gate`, `init`, `skills`                                 | keep                                                                                                            | —                                                  |
| five skills                                                                           | fold into one: write a spec and build from it                                                                   | —                                                  |
| settings                                                                              | keep `specs`, `tests`, `junit`, `test`, `ignore`, `tiers`, `caseSets`, `drift.base`, `command`; remove the rest | Each kept one has a journey                        |

1.0 is the release after 0.4.0 if the maintainer agrees (open decision); otherwise 0.5.0 removes
nothing and adds the warnings' fixes.
