---
id: ADR-009
title: A criterion can list cases that each need their own passing result
status: proposed
date: 2026-12-19
---

# ADR-009: Required cases

## Context

One passing test proves a criterion meant for several adapters, drivers or platforms (review
finding B3). Runners name variants differently: pytest `test_x[sqlite]`, Vitest and Jest
`it.each` interpolate into the name, Go subtests are `TestX/sqlite`, JUnit 5 `[1] sqlite`.

## Decision

- `verify.cases` on `test`, `property` and `model` lists case names.
- A result covers a case when its suite and test name hold the criterion ID and the case as a
  separate word: bounded by anything that is not a letter or digit, compared without case. This is
  the one rule for every runner, because every runner above puts the case in the name.
- The criterion passes only when every case has a passing result and none failed. The result lists
  each case as `passed`, `failed`, `skipped` or `missing`.
- Cases are part of `verify`, so adding or removing one changes the fingerprint.

## Consequences

A case name must appear in the test name, which is how every runner reports parameters already.

## Ready for acceptance

Prepared for the 0.3.0 release. The status stays `proposed` until the maintainer accepts it.

- **Shipped in:** 0.2.0.
- **Proven by:** PROOF-001 (`test/proof.test.ts`).
- **Since then:** 0.3.0 adds case sets (ADR-020, PROOF-008), so a list is declared once and can be read from a file the repository already keeps.
- **Open points:** A case name must appear in the test name. Runners that report parameters elsewhere (JUnit `<properties>`) are not read.
- **Recommendation:** accept as written.
