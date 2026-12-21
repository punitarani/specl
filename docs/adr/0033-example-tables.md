---
id: ADR-033
title: An example table is data on the rule, not required cases
status: proposed
date: 2026-12-21
---

# ADR-033: Example tables

Serves S6, G4.

## Decision

A pipe table inside a rule is stored on the criterion as `examples` (columns and rows of strings).
`import { examples } from '@punitarani/specl'` loads it in a TypeScript test:
`examples('specs/invoices.specl.md', 'round-at-total')`. A Python test reads the same table with a
ten-line helper shown in the skill. The values are written once, in the spec.

Rows are not cases (ADR-020): a case is found by name in a test name, and requiring a name per row
would rename tests (G7). A test that loads the table proves every row; one that does not is still a
test, and the rule's Break is what shows it is a real proof.
