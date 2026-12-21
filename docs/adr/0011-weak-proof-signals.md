---
id: ADR-011
title: Table-driven signals warn when proof looks weaker than the criterion
status: proposed
date: 2026-12-19
---

# ADR-011: Weak-proof signals

## Context

`verify: property` passes with one example test, `model` transitions are never compared with the
test, and a test that asserts nothing passes (review findings B1 and B2). The gate cannot judge a
test, and must not call a model (principle 1).

## Decision

- A table maps a file extension to markers: property-test markers (`@given`, `fc.assert`,
  `fc.property`, `rapid.Check`, `quickcheck`, `proptest!`, `@Property`), and assertion markers
  (`assert`, `expect(`, `t.Error`, `require.`, `assertEquals`, `should`). Hypothesis JUnit output
  (`hypothesis-statistics-*` properties) also counts as a property signal.
- For each linked test file in a known language: a `property` criterion with no property marker, a
  `model` criterion whose test files name none of its events, and a linked test file with no
  assertion marker get a `weak-proof` problem.
- An unknown extension means no claim, never a failure.
- Severity is `weakProof`, `off`, `warn` (default) or `error`. Markers are heuristics, so the
  default does not fail a repository.

## Consequences

The check is per file, not per test block, because block boundaries differ per language. It catches
the empty test and the wrong kind of test, not a weak assertion. Adequacy records (proposed in
ADR-014) are the place for judgment.

## Ready for acceptance

Prepared for the 0.3.0 release. The status stays `proposed` until the maintainer accepts it.

- **Shipped in:** 0.2.0.
- **Proven by:** PROOF-003 (`test/weak-proof.test.ts`), default `warn`.
- **Since then:** 0.3.0 adds planted bugs (ADR-023, PROOF-004 and PROOF-005), which prove a test catches a real bug where the heuristic can only guess.
- **Open points:** The check is per file and table-driven per language; a language without a row gets no claim. That is the intended behaviour, not a gap.
- **Recommendation:** accept as written.
