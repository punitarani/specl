---
id: ADR-020
title: A case list is declared once and referenced by name
status: proposed
date: 2026-12-21
---

# ADR-020: Case sets

Extends ADR-009. Serves R5 (journey J5).

## Decision

- Config `caseSets` names case lists: `{ "adapters": ["sqlite", "postgres"] }`, or reads one from a
  file the repository already keeps: `{ "versions": { "file": ".github/workflows/ci.yml", "key":
  "jobs.test.strategy.matrix.python" } }`. JSON, YAML and text files (one case per line) are read.
  YAML is read with every scalar as a string, so `3.10` stays `3.10`.
- `verify.caseSet: adapters` on a `test`, `property` or `model` criterion requires each case of
  the set, exactly as if they were listed in `cases`. A criterion names `cases` or `caseSet`, not
  both. An unknown set, a missing file or key, or a list that is not all strings and numbers is a
  compile error.
- The compiler resolves the set into the contract and the generated index, so a case added to the
  set changes the generated files: until they are recompiled the gate fails with
  `generated-stale`, and after that every criterion using the set needs a result for the new case.
- Removing a case is a weakening. A case that the base index required and the working tree does
  not is reported by the `amended` rule, once per set, naming every criterion that used it, unless
  the set carries a `changeReason` that is new in the diff: `{ "file": ..., "key": ...,
  "changeReason": "Python 3.9 reached end of life" }`.

## Rejected

- Evaluating GitHub Actions `include` and `exclude`: the key must hold a plain list. A matrix
  built by expressions is read from a list file the workflow also reads.
- Putting resolved cases in the fingerprint: adding a case would then invalidate every recipe and
  attestation and count as rewording. Adding a case asks for more; it is not an amendment.
